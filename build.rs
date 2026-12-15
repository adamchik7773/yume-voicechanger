fn main() {
    println!("cargo:rerun-if-changed=assets/yume.ico");
    winresource::WindowsResource::new()
        .set_icon("assets/yume.ico")
        .set("FileDescription", "Yume Beta")
        .set("ProductName", "Yume Beta")
        .compile()
        .expect("Windows resource compiler");
}
