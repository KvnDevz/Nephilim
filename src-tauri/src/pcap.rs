//! Minimal, dependency-free bindings for the Npcap/WinPcap runtime (`wpcap.dll`).
//!
//! The DLL is resolved at runtime rather than link time so Nephilim builds and runs
//! without the Npcap SDK installed -- only the driver the user already has.

use libloading::Library;
use parking_lot::Mutex;
use std::ffi::{c_char, c_int, c_uchar, c_uint, c_void, CStr};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

pub type PcapT = *mut c_void;

/// Default kernel capture ring buffer size (2 MiB).
const KERNEL_BUFFER_BYTES: c_int = 2 * 1024 * 1024;
const MAX_FRAME_LEN: usize = 65_535;

/// Candidate `(wpcap_path, optional_sibling_packet_dll)` pairs, Npcap first.
pub(crate) const WPCAP_CANDIDATES: &[(&str, Option<&str>)] = &[
    (
        "C:\\Windows\\System32\\Npcap\\wpcap.dll",
        Some("C:\\Windows\\System32\\Npcap\\Packet.dll"),
    ),
    ("C:\\Windows\\System32\\wpcap.dll", None),
    ("wpcap.dll", None),
];

#[repr(C)]
pub struct Timeval {
    pub tv_sec: i32,
    pub tv_usec: i32,
}

#[repr(C)]
pub struct PcapPkthdr {
    pub ts: Timeval,
    pub caplen: c_uint,
    pub len: c_uint,
}

#[repr(C)]
pub struct PcapIf {
    pub next: *mut PcapIf,
    pub name: *mut c_char,
    pub description: *mut c_char,
    pub addresses: *mut c_void,
    pub flags: c_uint,
}

#[repr(C)]
pub struct BpfProgram {
    pub bf_len: c_uint,
    pub bf_insns: *mut c_void,
}

/// WinPcap/Npcap `struct pcap_stat` (Windows layout has three extra counters).
#[repr(C)]
#[derive(Default, Clone, Copy)]
pub struct PcapStat {
    pub ps_recv: c_uint,
    pub ps_drop: c_uint,
    pub ps_ifdrop: c_uint,
    pub ps_capt: c_uint,
    pub ps_sent: c_uint,
    pub ps_netdrop: c_uint,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NextFrame {
    Packet(Vec<u8>),
    Timeout,
    Closed,
    Error(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum NextStatus {
    Timeout,
    Closed,
    Error(String),
}

pub(crate) fn classify_next_rc(rc: c_int, closing: bool, err: &str) -> NextStatus {
    if rc == 0 {
        return NextStatus::Timeout;
    }
    if closing || rc == -2 {
        return NextStatus::Closed;
    }
    let msg = err.trim();
    if msg.is_empty() {
        NextStatus::Error(format!("capture read failed (rc={rc})"))
    } else {
        NextStatus::Error(msg.to_string())
    }
}

type FnFindAllDevs = unsafe extern "C" fn(*mut *mut PcapIf, *mut c_char) -> c_int;
type FnFreeAllDevs = unsafe extern "C" fn(*mut PcapIf);
type FnOpenLive = unsafe extern "C" fn(*const c_char, c_int, c_int, c_int, *mut c_char) -> PcapT;
type FnClose = unsafe extern "C" fn(PcapT);
type FnNextEx = unsafe extern "C" fn(PcapT, *mut *mut PcapPkthdr, *mut *const c_uchar) -> c_int;
type FnSendPacket = unsafe extern "C" fn(PcapT, *const c_uchar, c_int) -> c_int;
type FnDatalink = unsafe extern "C" fn(PcapT) -> c_int;
type FnGetErr = unsafe extern "C" fn(PcapT) -> *const c_char;
type FnCompile = unsafe extern "C" fn(PcapT, *mut BpfProgram, *const c_char, c_int, c_uint) -> c_int;
type FnSetFilter = unsafe extern "C" fn(PcapT, *mut BpfProgram) -> c_int;
type FnFreeCode = unsafe extern "C" fn(*mut BpfProgram);
type FnStats = unsafe extern "C" fn(PcapT, *mut PcapStat) -> c_int;
type FnSetBuff = unsafe extern "C" fn(PcapT, c_int) -> c_int;
type FnBreakLoop = unsafe extern "C" fn(PcapT);

/// Resolved entry points. Kept alive for the process lifetime.
pub struct PcapApi {
    _packet_lib: Option<Library>,
    _lib: Library,
    findalldevs: FnFindAllDevs,
    freealldevs: FnFreeAllDevs,
    open_live: FnOpenLive,
    close: FnClose,
    next_ex: FnNextEx,
    send_packet: FnSendPacket,
    datalink: FnDatalink,
    geterr: FnGetErr,
    compile: FnCompile,
    setfilter: FnSetFilter,
    freecode: FnFreeCode,
    stats: Option<FnStats>,
    setbuff: Option<FnSetBuff>,
    breakloop: Option<FnBreakLoop>,
}

unsafe impl Send for PcapApi {}
unsafe impl Sync for PcapApi {}

pub struct DeviceInfo {
    pub name: String,
    pub description: String,
}

impl PcapApi {
    fn load() -> Result<PcapApi, String> {
        let mut last_err = String::new();
        for &(path, packet_path) in WPCAP_CANDIDATES {
            match unsafe { Self::load_from(path, packet_path) } {
                Ok(api) => return Ok(api),
                Err(e) => last_err = e,
            }
        }
        Err(format!(
            "Npcap/WinPcap was not found ({last_err}). Install Npcap from https://npcap.com and relaunch Nephilim."
        ))
    }

    unsafe fn load_from(path: &str, packet_path: Option<&str>) -> Result<PcapApi, String> {
        // Pre-load sibling Packet.dll from Npcap directory so wpcap.dll resolves
        // its dependency cleanly even when Npcap is installed without WinPcap-compat mode.
        let packet_lib = packet_path.and_then(|p| Library::new(p).ok());
        let lib = Library::new(path).map_err(|e| format!("LoadLibrary({path}): {e}"))?;

        macro_rules! grab {
            ($name:literal, $ty:ty) => {{
                let sym: libloading::Symbol<$ty> =
                    lib.get($name).map_err(|e| format!("{}: {e}", stringify!($name)))?;
                *sym
            }};
        }

        let findalldevs = grab!(b"pcap_findalldevs\0", FnFindAllDevs);
        let freealldevs = grab!(b"pcap_freealldevs\0", FnFreeAllDevs);
        let open_live = grab!(b"pcap_open_live\0", FnOpenLive);
        let close = grab!(b"pcap_close\0", FnClose);
        let next_ex = grab!(b"pcap_next_ex\0", FnNextEx);
        let send_packet = grab!(b"pcap_sendpacket\0", FnSendPacket);
        let datalink = grab!(b"pcap_datalink\0", FnDatalink);
        let geterr = grab!(b"pcap_geterr\0", FnGetErr);
        let compile = grab!(b"pcap_compile\0", FnCompile);
        let setfilter = grab!(b"pcap_setfilter\0", FnSetFilter);
        let freecode = grab!(b"pcap_freecode\0", FnFreeCode);
        let stats = lib.get::<FnStats>(b"pcap_stats\0").ok().map(|s| *s);
        let setbuff = lib.get::<FnSetBuff>(b"pcap_setbuff\0").ok().map(|s| *s);
        let breakloop = lib.get::<FnBreakLoop>(b"pcap_breakloop\0").ok().map(|s| *s);

        Ok(PcapApi {
            _packet_lib: packet_lib,
            _lib: lib,
            findalldevs,
            freealldevs,
            open_live,
            close,
            next_ex,
            send_packet,
            datalink,
            geterr,
            compile,
            setfilter,
            freecode,
            stats,
            setbuff,
            breakloop,
        })
    }

    /// Enumerate adapters visible to the capture driver.
    pub fn list_devices(&self) -> Result<Vec<DeviceInfo>, String> {
        let mut head: *mut PcapIf = std::ptr::null_mut();
        let mut errbuf = [0 as c_char; 256];

        let rc = unsafe { (self.findalldevs)(&mut head, errbuf.as_mut_ptr()) };
        if rc != 0 {
            let msg = unsafe { CStr::from_ptr(errbuf.as_ptr()) }
                .to_string_lossy()
                .into_owned();
            return Err(format!("pcap_findalldevs failed: {msg}"));
        }

        let mut out = Vec::new();
        let mut cur = head;
        while !cur.is_null() {
            let d = unsafe { &*cur };
            let name = if d.name.is_null() {
                String::new()
            } else {
                unsafe { CStr::from_ptr(d.name) }
                    .to_string_lossy()
                    .into_owned()
            };
            let description = if d.description.is_null() {
                String::new()
            } else {
                unsafe { CStr::from_ptr(d.description) }
                    .to_string_lossy()
                    .into_owned()
            };
            out.push(DeviceInfo { name, description });
            cur = d.next;
        }

        unsafe { (self.freealldevs)(head) };
        Ok(out)
    }

    /// Open a live capture. `self` must be `'static` because the returned
    /// `Capture` borrows the resolved function table for its whole lifetime.
    pub fn open(
        &'static self,
        device: &str,
        snaplen: i32,
        promisc: bool,
        timeout_ms: i32,
    ) -> Result<Capture, String> {
        let cname = std::ffi::CString::new(device).map_err(|e| e.to_string())?;
        let mut errbuf = [0 as c_char; 256];

        let handle = unsafe {
            (self.open_live)(
                cname.as_ptr(),
                snaplen,
                if promisc { 1 } else { 0 },
                timeout_ms,
                errbuf.as_mut_ptr(),
            )
        };
        if handle.is_null() {
            let msg = unsafe { CStr::from_ptr(errbuf.as_ptr()) }
                .to_string_lossy()
                .into_owned();
            return Err(format!(
                "pcap_open_live({device}) failed: {msg}. Nephilim needs Administrator and an active adapter."
            ));
        }

        // Best-effort 2 MiB kernel ring buffer so heavy forwarding drops fewer packets.
        if let Some(setbuff) = self.setbuff {
            let _ = unsafe { setbuff(handle, KERNEL_BUFFER_BYTES) };
        }

        Ok(Capture {
            api: self,
            handle,
            read_lock: Mutex::new(()),
            op_lock: Mutex::new(()),
            closing: AtomicBool::new(false),
        })
    }
}

/// Thread-safe wrapper around a live capture handle.
///
/// Lock order is strictly `read_lock` -> `op_lock`. `read_lock` serializes
/// `pcap_next_ex` calls; `op_lock` serializes `send`, `stats`, `datalink`,
/// filter calls, and `pcap_geterr` reads so `wpcap.dll` never races on `pcap_t`.
pub struct Capture {
    api: &'static PcapApi,
    handle: PcapT,
    read_lock: Mutex<()>,
    op_lock: Mutex<()>,
    closing: AtomicBool,
}

unsafe impl Send for Capture {}
unsafe impl Sync for Capture {}

impl Capture {
    /// Reads `pcap_geterr` while caller already holds `op_lock`.
    fn last_error_locked(&self) -> String {
        let ptr = unsafe { (self.api.geterr)(self.handle) };
        if ptr.is_null() {
            return String::new();
        }
        unsafe { CStr::from_ptr(ptr) }
            .to_string_lossy()
            .into_owned()
    }

    fn last_error(&self) -> String {
        let _g = self.op_lock.lock();
        self.last_error_locked()
    }

    pub fn datalink(&self) -> i32 {
        let _g = self.op_lock.lock();
        unsafe { (self.api.datalink)(self.handle) }
    }

    /// Signals `pcap_breakloop` so a blocked reader thread wakes up immediately.
    pub fn mark_closing(&self) {
        self.closing.store(true, Ordering::SeqCst);
        if let Some(breakloop) = self.api.breakloop {
            unsafe { breakloop(self.handle) };
        }
    }

    /// Reads the next frame, distinguishing normal read timeouts from fatal driver errors.
    pub fn next_frame(&self) -> NextFrame {
        let _rg = self.read_lock.lock();
        if self.closing.load(Ordering::SeqCst) {
            return NextFrame::Closed;
        }
        let mut hdr: *mut PcapPkthdr = std::ptr::null_mut();
        let mut data: *const c_uchar = std::ptr::null();

        let rc = unsafe { (self.api.next_ex)(self.handle, &mut hdr, &mut data) };
        if rc == 1 {
            if hdr.is_null() || data.is_null() {
                return NextFrame::Timeout;
            }
            let h = unsafe { &*hdr };
            let len = h.caplen as usize;
            if len == 0 || len > MAX_FRAME_LEN {
                return NextFrame::Timeout;
            }
            let bytes = unsafe { std::slice::from_raw_parts(data, len) }.to_vec();
            return NextFrame::Packet(bytes);
        }

        let err = if rc < 0 && rc != -2 {
            self.last_error()
        } else {
            String::new()
        };
        match classify_next_rc(rc, self.closing.load(Ordering::SeqCst), &err) {
            NextStatus::Timeout => NextFrame::Timeout,
            NextStatus::Closed => NextFrame::Closed,
            NextStatus::Error(msg) => NextFrame::Error(msg),
        }
    }

    /// Compatibility wrapper returning `Some(frame)` only for captured packets.
    #[allow(dead_code)]
    pub fn next(&self) -> Option<Vec<u8>> {
        match self.next_frame() {
            NextFrame::Packet(f) => Some(f),
            _ => None,
        }
    }

    pub fn send(&self, frame: &[u8]) -> Result<(), String> {
        if frame.is_empty() {
            return Ok(());
        }
        if frame.len() > MAX_FRAME_LEN {
            return Err(format!("frame too large ({} bytes)", frame.len()));
        }
        let _g = self.op_lock.lock();
        let rc = unsafe {
            (self.api.send_packet)(
                self.handle,
                frame.as_ptr() as *const c_uchar,
                frame.len() as c_int,
            )
        };
        if rc != 0 {
            let msg = self.last_error_locked();
            return Err(format!("pcap_sendpacket: {msg}"));
        }
        Ok(())
    }

    /// Non-blocking best-effort send for panic teardown (never deadlocks if
    /// `op_lock` is already held by the panicking thread).
    #[allow(dead_code)]
    pub fn try_send(&self, frame: &[u8]) -> Result<(), String> {
        if frame.is_empty() || frame.len() > MAX_FRAME_LEN {
            return Ok(());
        }
        let Some(_g) = self.op_lock.try_lock() else {
            return Err("capture op_lock busy".into());
        };
        let rc = unsafe {
            (self.api.send_packet)(
                self.handle,
                frame.as_ptr() as *const c_uchar,
                frame.len() as c_int,
            )
        };
        if rc != 0 {
            let msg = self.last_error_locked();
            return Err(format!("pcap_sendpacket: {msg}"));
        }
        Ok(())
    }

    pub fn install_filter(&self, expr: &str) -> Result<(), String> {
        self.try_filter(expr)
    }

    /// Compiles a filter and reports whether the adapter can apply it.
    pub fn try_filter(&self, expr: &str) -> Result<(), String> {
        let _g = self.op_lock.lock();
        let mut prog = BpfProgram {
            bf_len: 0,
            bf_insns: std::ptr::null_mut(),
        };
        let cekpr = std::ffi::CString::new(expr).map_err(|e| e.to_string())?;

        let rc =
            unsafe { (self.api.compile)(self.handle, &mut prog, cekpr.as_ptr(), 1, 0xFFFF_FFFF) };
        if rc != 0 {
            let msg = self.last_error_locked();
            return Err(format!("pcap_compile: {msg}"));
        }

        let rc = unsafe { (self.api.setfilter)(self.handle, &mut prog) };
        unsafe { (self.api.freecode)(&mut prog) };
        if rc != 0 {
            let msg = self.last_error_locked();
            return Err(format!("pcap_setfilter: {msg}"));
        }
        Ok(())
    }

    pub fn stats(&self) -> Option<PcapStat> {
        let f = self.api.stats?;
        let _g = self.op_lock.lock();
        let mut st = PcapStat::default();
        let rc = unsafe { f(self.handle, &mut st) };
        if rc == 0 {
            Some(st)
        } else {
            None
        }
    }
}

impl Drop for Capture {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            unsafe { (self.api.close)(self.handle) };
            self.handle = std::ptr::null_mut();
        }
    }
}

pub fn api() -> Result<&'static PcapApi, String> {
    static API: OnceLock<Result<PcapApi, String>> = OnceLock::new();
    match API.get_or_init(PcapApi::load) {
        Ok(a) => Ok(a),
        Err(e) => Err(e.clone()),
    }
}

/// Datalink types we understand.
pub const DLT_EN10MB: i32 = 1;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classify_next_rc_distinguishes_timeout_eof_and_error() {
        assert_eq!(classify_next_rc(0, false, ""), NextStatus::Timeout);
        assert_eq!(classify_next_rc(-2, true, ""), NextStatus::Closed);
        assert_eq!(
            classify_next_rc(-1, false, "interface down"),
            NextStatus::Error("interface down".into())
        );
        assert_eq!(
            classify_next_rc(-1, false, ""),
            NextStatus::Error("capture read failed (rc=-1)".into())
        );
    }

    #[test]
    fn dll_candidates_prefer_npcap_before_bare_wpcap() {
        let npcap_idx = WPCAP_CANDIDATES
            .iter()
            .position(|(p, _)| p.contains("Npcap"))
            .expect("Npcap path must be listed");
        let bare_idx = WPCAP_CANDIDATES
            .iter()
            .position(|(p, _)| *p == "wpcap.dll")
            .expect("bare wpcap.dll fallback must be listed");
        assert!(npcap_idx < bare_idx);
    }
}
