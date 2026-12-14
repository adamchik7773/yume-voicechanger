fn main() {
    println!("cargo:rerun-if-changed=assets/yume.ico");
    winresource::WindowsResource::new()
        .set_icon("assets/yume.ico")
        .set("FileDescription", "Yume VoiceChanger")
        .set("ProductName", "Yume VoiceChanger")
        .compile()
        .expect("Windows resource compiler");
}
