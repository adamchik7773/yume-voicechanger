use serde_json::{Value, json};
use std::fs::File;
use std::io::{self, BufRead, BufReader, Write};
use std::os::windows::{
    io::{AsRawHandle, FromRawHandle, OwnedHandle},
    process::CommandExt,
};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use tao::event_loop::EventLoopProxy;
use windows_sys::Win32::System::JobObjects::*;

// The Windows venv launcher and FAISS worker must quit together, including after a crash.
pub struct Worker {
    job: Option<OwnedHandle>,
    child: Child,
}
impl Drop for Worker {
    fn drop(&mut self) {
        drop(self.job.take());
        let _ = self.child.kill();
        // Windows releases the process handle on drop; don't wait on a stuck driver
        // on the UI thread. Closing the job also terminates descendant processes.
    }
}

fn job() -> io::Result<OwnedHandle> {
    // All pointers refer to stack values for the call duration. The handle is owned here.
    unsafe {
        let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if handle.is_null() {
            return Err(io::Error::last_os_error());
        }
        let owned = OwnedHandle::from_raw_handle(handle);
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            handle,
            JobObjectExtendedLimitInformation,
            (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            std::mem::size_of_val(&info) as u32,
        ) == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(owned)
    }
}

pub fn spawn(
    root: &Path,
    dir: &Path,
    v: &Value,
    id: u64,
    tx: EventLoopProxy<Value>,
) -> io::Result<Worker> {
    let group = job()?;
    let devices = v["op"] == "devices";
    let log = File::create(dir.join(if devices { "devices.log" } else { "engine.log" }))?;
    let child = Command::new(root.join(".venv/Scripts/python.exe"))
        .current_dir(root)
        .creation_flags(0x08000004)
        .env("HF_HUB_OFFLINE", "1")
        .env("HF_HOME", dir.join("cache"))
        .args(["-E", "-s", "-u", "-X", "utf8", "engine.py"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(log)
        .spawn()?;
    let mut worker = Worker {
        job: Some(group),
        child,
    };
    // Start suspended so Python cannot spawn a child outside the job.
    let job_handle = worker.job.as_ref().unwrap().as_raw_handle();
    let proc_handle = worker.child.as_raw_handle();
    if unsafe { AssignProcessToJobObject(job_handle, proc_handle) } == 0 {
        return Err(io::Error::last_os_error());
    }
    resume(worker.child.id())?;
    let mut input = worker.child.stdin.take().unwrap();
    let output = worker.child.stdout.take().unwrap();
    let request = v.to_string();
    std::thread::spawn(move || {
        let mut replied = false;
        // A stalled launcher must not block the UI while the pipe is being written.
        let _ = writeln!(input, "{request}");
        drop(input);
        for line in BufReader::new(output).lines().map_while(Result::ok) {
            if let Ok(data) = serde_json::from_str::<Value>(&line) {
                replied = true;
                if tx
                    .send_event(json!({"op":"reply","id":id,"data":data}))
                    .is_err()
                {
                    return;
                }
            }
        }
        let data = if devices && !replied {
            // A broken virtual environment can exit before engine.py starts.
            json!({"ended":true,"error":"setup"})
        } else {
            json!({"ended":true})
        };
        let _ = tx.send_event(json!({"op":"reply","id":id,"data":data}));
    });
    Ok(worker)
}

fn resume(pid: u32) -> io::Result<()> {
    use windows_sys::Win32::{
        Foundation::INVALID_HANDLE_VALUE,
        System::{Diagnostics::ToolHelp::*, Threading::*},
    };
    // The suspended launcher has one thread, and its process handle remains open here.
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
        if snap == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        let _owned = OwnedHandle::from_raw_handle(snap);
        let mut row = THREADENTRY32 {
            dwSize: std::mem::size_of::<THREADENTRY32>() as u32,
            ..Default::default()
        };
        let mut ok = Thread32First(snap, &mut row);
        while ok != 0 {
            if row.th32OwnerProcessID == pid {
                let thread = OpenThread(THREAD_SUSPEND_RESUME, 0, row.th32ThreadID);
                if thread.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let _owned = OwnedHandle::from_raw_handle(thread);
                if ResumeThread(thread) == u32::MAX {
                    return Err(io::Error::last_os_error());
                }
                return Ok(());
            }
            ok = Thread32Next(snap, &mut row);
        }
        Err(io::Error::last_os_error())
    }
}
