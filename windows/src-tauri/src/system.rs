// KAI's system stats: the numbers behind the island's system card. On Windows
// they come from the OS; elsewhere the command returns nulls and zeroes.

use serde::Serialize;

#[cfg(windows)]
use std::{collections::HashMap, sync::Mutex};

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct SystemStats {
    pub cpu_percent: Option<f64>,
    pub gpu_percent: Option<f64>,
    pub ram_used_bytes: u64,
    pub ram_total_bytes: u64,
    pub cpu_temp_c: Option<f64>,
    pub gpu_temp_c: Option<f64>,
}

/// One row of the card's optional "busiest processes" view.
#[derive(Serialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProcessStat {
    pub pid: u32,
    pub name: String,
    pub cpu_percent: f64,
    pub ram_bytes: u64,
}

/// FILETIME is two 32-bit halves; put them back together as one 100 ns tick count.
fn filetime_u64(low: u32, high: u32) -> u64 {
    ((high as u64) << 32) | low as u64
}

/// Never hand the UI a percentage outside 0..=100 (or a NaN it cannot serialise).
fn clamp_percent(value: f64) -> Option<f64> {
    if !value.is_finite() {
        return None;
    }
    Some(value.clamp(0.0, 100.0))
}

/// ACPI thermal zones report Kelvin in tenths of a degree.
fn kelvin_tenths_to_celsius(tenths: f64) -> Option<f64> {
    if !tenths.is_finite() {
        return None;
    }
    let celsius = tenths / 10.0 - 273.15;
    // Some firmware reports 0 or other nonsense; that is no sensor reading.
    (-50.0..=150.0).contains(&celsius).then_some(celsius)
}

/// A process's share of all CPU time since the previous read, in 0…=100.
/// GetSystemTimes already sums every core, so no multiplier is needed here.
fn process_cpu_percent(delta_ticks: u64, system_delta: u64) -> f64 {
    if system_delta == 0 {
        return 0.0;
    }
    let ratio = (delta_ticks as f64) * 100.0 / (system_delta as f64);
    clamp_percent(ratio).unwrap_or(0.0)
}

/// ToolHelp's fixed UTF-16 buffer, without the `.exe` suffix.
fn exe_name(raw: &[u16]) -> String {
    let len = raw.iter().position(|c| *c == 0).unwrap_or(raw.len());
    let name = String::from_utf16_lossy(&raw[..len]);
    if name.len() >= 4 && name[name.len() - 4..].eq_ignore_ascii_case(".exe") {
        name[..name.len() - 4].to_string()
    } else {
        name
    }
}

/// The idle process, the system process and KAI itself are not interesting rows.
fn should_skip(pid: u32, own_pid: u32, name: &str) -> bool {
    pid == 0 || pid == 4 || pid == own_pid || name.is_empty()
        || name.eq_ignore_ascii_case("idle") || name.eq_ignore_ascii_case("_total")
}

fn rank_processes(mut rows: Vec<ProcessStat>) -> Vec<ProcessStat> {
    rows.sort_by(|a, b| {
        b.cpu_percent.total_cmp(&a.cpu_percent).then_with(|| b.ram_bytes.cmp(&a.ram_bytes))
    });
    rows.truncate(3);
    rows
}

#[cfg(windows)]
#[tauri::command]
pub async fn system_stats() -> SystemStats {
    tauri::async_runtime::spawn_blocking(|| {
        let (ram_used_bytes, ram_total_bytes) = ram_snapshot();
        SystemStats {
            cpu_percent: cpu_percent(),
            gpu_percent: gpu_percent(),
            ram_used_bytes,
            ram_total_bytes,
            cpu_temp_c: cpu_temp_cached(),
            // Windows has no stable public GPU temperature API: it lives behind
            // vendor SDKs (NVML, ADL, etc.), which would mean new dependencies.
            gpu_temp_c: None,
        }
    })
    .await
    .unwrap_or_default()
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn system_stats() -> SystemStats {
    SystemStats::default()
}

/// Pulled only by the expanded card's process view, at most once a second.
#[cfg(windows)]
#[tauri::command]
pub async fn system_processes() -> Vec<ProcessStat> {
    tauri::async_runtime::spawn_blocking(process_rows).await.unwrap_or_default()
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn system_processes() -> Vec<ProcessStat> {
    Vec::new()
}

/// One GetSystemTimes snapshot: idle, kernel (idle included) and user ticks.
#[cfg(windows)]
fn system_totals() -> Option<(u64, u64, u64)> {
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::System::Threading::GetSystemTimes;

    let (mut idle, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default());
    unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.ok()?;
    Some((
        filetime_u64(idle.dwLowDateTime, idle.dwHighDateTime),
        filetime_u64(kernel.dwLowDateTime, kernel.dwHighDateTime),
        filetime_u64(user.dwLowDateTime, user.dwHighDateTime),
    ))
}

/// CPU load since the previous call. GetSystemTimes' kernel time already
/// includes idle time, so busy = kernel + user - idle and the total is kernel + user.
#[cfg(windows)]
fn cpu_percent() -> Option<f64> {
    static PREVIOUS: Mutex<Option<(u64, u64, u64)>> = Mutex::new(None);

    let current = system_totals()?;
    let mut previous = PREVIOUS.lock().ok()?;
    // The first call only establishes the baseline.
    let percent = (*previous).and_then(|(last_idle, last_kernel, last_user)| {
        let idle_delta = current.0.checked_sub(last_idle)?;
        let kernel_delta = current.1.checked_sub(last_kernel)?;
        let user_delta = current.2.checked_sub(last_user)?;
        let total = kernel_delta.checked_add(user_delta)?;
        let busy = total.checked_sub(idle_delta)?;
        (total > 0)
            .then(|| busy as f64 * 100.0 / total as f64)
            .and_then(clamp_percent)
    });
    *previous = Some(current);
    percent
}

/// The process view keeps its own CPU baseline: `system_stats` and `system_processes`
/// are pulled by different surfaces and must not consume each other's samples.
#[cfg(windows)]
fn process_system_delta() -> Option<(u64, u64, u64)> {
    static PREVIOUS: Mutex<Option<(u64, u64, u64)>> = Mutex::new(None);

    let current = system_totals()?;
    let mut previous = PREVIOUS.lock().ok()?;
    let delta = (*previous).and_then(|(last_idle, last_kernel, last_user)| {
        Some((
            current.0.checked_sub(last_idle)?,
            current.1.checked_sub(last_kernel)?,
            current.2.checked_sub(last_user)?,
        ))
    });
    *previous = Some(current);
    delta
}

#[cfg(windows)]
static PROCESS_PREVIOUS: Mutex<Option<HashMap<u32, (u64, u64)>>> = Mutex::new(None);

/// Top three processes by CPU, then RAM. The first call has no baseline, so it
/// reports zero CPU and still shows the three largest working sets.
#[cfg(windows)]
fn process_rows() -> Vec<ProcessStat> {
    use windows::Win32::Foundation::{CloseHandle, FILETIME};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };

    let Some((_, kernel_delta, user_delta)) = process_system_delta() else { return Vec::new() };
    let Some(system_delta) = kernel_delta.checked_add(user_delta).filter(|v| *v > 0) else {
        return Vec::new();
    };
    let Ok(mut previous_guard) = PROCESS_PREVIOUS.lock() else { return Vec::new() };
    let previous = previous_guard.clone().unwrap_or_default();
    let own_pid = std::process::id();
    let mut rows = Vec::new();
    let mut next = HashMap::new();

    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return Vec::new() };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        while more {
            let pid = entry.th32ProcessID;
            let name = exe_name(&entry.szExeFile);
            if !should_skip(pid, own_pid, &name) {
                if let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                    let (mut creation, mut exit, mut kernel, mut user) =
                        (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
                    if GetProcessTimes(handle, &mut creation, &mut exit, &mut kernel, &mut user).is_ok() {
                        let created = filetime_u64(creation.dwLowDateTime, creation.dwHighDateTime);
                        let ticks = filetime_u64(kernel.dwLowDateTime, kernel.dwHighDateTime)
                            .saturating_add(filetime_u64(user.dwLowDateTime, user.dwHighDateTime));
                        let mut counters = PROCESS_MEMORY_COUNTERS {
                            cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
                            ..Default::default()
                        };
                        let ram_bytes = if K32GetProcessMemoryInfo(handle, &mut counters, counters.cb).as_bool() {
                            counters.WorkingSetSize as u64
                        } else {
                            0
                        };
                        let cpu_percent = previous
                            .get(&pid)
                            .filter(|(old_created, _)| *old_created == created)
                            .map(|(_, old_ticks)| process_cpu_percent(ticks.saturating_sub(*old_ticks), system_delta))
                            .unwrap_or(0.0);
                        next.insert(pid, (created, ticks));
                        rows.push(ProcessStat { pid, name, cpu_percent, ram_bytes });
                    }
                    let _ = CloseHandle(handle);
                }
            }
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }

    *previous_guard = Some(next);
    rank_processes(rows)
}

/// Used physical memory from one snapshot, so used and total always agree.
#[cfg(windows)]
fn ram_snapshot() -> (u64, u64) {
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

    let mut status = MEMORYSTATUSEX::default();
    status.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
    if unsafe { GlobalMemoryStatusEx(&mut status) }.is_err() {
        return (0, 0);
    }
    (status.ullTotalPhys.saturating_sub(status.ullAvailPhys), status.ullTotalPhys)
}

/// GPU utilization from PDH's wildcard GPU Engine counter. The query and counter
/// live in the static so successive calls have the two samples PDH needs for a
/// delta. Handles are stored as usizes (PDH's own handle types are raw pointers
/// and not Send), only ever touched under this mutex.
#[cfg(windows)]
fn gpu_percent() -> Option<f64> {
    use std::ffi::c_void;

    use windows::core::{BSTR, PCWSTR};
    use windows::Win32::System::Performance::{
        PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
        PdhOpenQueryW, PDH_FMT_COUNTERVALUE_ITEM_W, PDH_CSTATUS_VALID_DATA, PDH_FMT_DOUBLE,
        PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA,
    };

    static QUERY: Mutex<Option<(usize, usize)>> = Mutex::new(None);

    let mut stored = QUERY.lock().ok()?;
    let (query, counter) = match *stored {
        Some((query, counter)) => (PDH_HQUERY(query as *mut c_void), PDH_HCOUNTER(counter as *mut c_void)),
        None => {
            let mut query = PDH_HQUERY::default();
            let mut counter = PDH_HCOUNTER::default();
            unsafe {
                if PdhOpenQueryW(PCWSTR::null(), 0, &mut query) != 0 {
                    return None;
                }
                // English names keep this working on non-English Windows.
                let path = BSTR::from(r"\\GPU Engine(*)\Utilization Percentage");
                if PdhAddEnglishCounterW(query, &path, 0, &mut counter) != 0
                    || PdhCollectQueryData(query) != 0
                {
                    PdhCloseQuery(query);
                    return None;
                }
            }
            *stored = Some((query.0 as usize, counter.0 as usize));
            (query, counter)
        }
    };

    unsafe {
        if PdhCollectQueryData(query) != 0 {
            return None;
        }
        // Ask for the byte size first, then size the item buffer from it.
        let mut size = 0u32;
        let mut count = 0u32;
        let status = PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut count, None);
        if status != PDH_MORE_DATA || size == 0 {
            return None;
        }
        let slots = size as usize / std::mem::size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>();
        if slots == 0 {
            return None;
        }
        let mut items = vec![PDH_FMT_COUNTERVALUE_ITEM_W::default(); slots];
        let status = PdhGetFormattedCounterArrayW(
            counter,
            PDH_FMT_DOUBLE,
            &mut size,
            &mut count,
            Some(items.as_mut_ptr()),
        );
        if status != 0 || count == 0 || count as usize > slots {
            return None;
        }
        // Wildcards expand to one item per GPU engine; show the busiest one.
        let mut busiest: Option<f64> = None;
        for item in items.iter().take(count as usize) {
            if item.FmtValue.CStatus != PDH_CSTATUS_VALID_DATA {
                continue;
            }
            let value = item.FmtValue.Anonymous.doubleValue;
            if value.is_finite() {
                busiest = Some(busiest.map_or(value, |best: f64| best.max(value)));
            }
        }
        busiest.and_then(clamp_percent)
    }
}

/// WMI can be slow and the island refreshes every second, so keep the reading
/// (even a failed one) for five seconds. This is a single system/ACPI sensor,
/// not a per-core CPU reading; most desktops expose no such sensor at all.
#[cfg(windows)]
fn cpu_temp_cached() -> Option<f64> {
    use std::time::{Duration, Instant};

    static CACHE: Mutex<(Option<Instant>, Option<f64>)> = Mutex::new((None, None));

    let now = Instant::now();
    if let Ok(cache) = CACHE.lock() {
        if let Some(at) = cache.0 {
            if now.duration_since(at) < Duration::from_secs(5) {
                return cache.1;
            }
        }
    }
    let value = read_cpu_temp_wmi();
    if let Ok(mut cache) = CACHE.lock() {
        *cache = (Some(now), value);
    }
    value
}

#[cfg(windows)]
fn read_cpu_temp_wmi() -> Option<f64> {
    use windows::core::BSTR;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
    };
    use windows::Win32::System::Variant::{VARIANT, VT_I4, VT_UI4};
    use windows::Win32::System::Wmi::{
        IWbemClassObject, IWbemContext, IWbemLocator, WbemLocator,
        WBEM_FLAG_FORWARD_ONLY, WBEM_FLAG_RETURN_IMMEDIATELY,
    };

    // spawn_blocking threads are not STA. If this thread has COM in another
    // mode already, leave it alone and simply report no sensor.
    let com = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
    if com.is_err() {
        return None;
    }
    let result = (|| {
        let locator: IWbemLocator = unsafe { CoCreateInstance(&WbemLocator, None, CLSCTX_ALL) }.ok()?;
        let empty = BSTR::new();
        let namespace = BSTR::from("root\\wmi");
        let services = unsafe {
            locator.ConnectServer(
                &namespace,
                &empty,
                &empty,
                &empty,
                0,
                &empty,
                None::<&IWbemContext>,
            )
        }
        .ok()?;
        let language = BSTR::from("WQL");
        let query_text = BSTR::from("SELECT CurrentTemperature FROM MSAcpi_ThermalZoneTemperature");
        let results = unsafe {
            services.ExecQuery(
                &language,
                &query_text,
                WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY,
                None::<&IWbemContext>,
            )
        }
        .ok()?;

        // A two-second bound keeps a wedged WMI service from stalling the call.
        let mut objects = [None::<IWbemClassObject>];
        let mut returned = 0u32;
        let hr = unsafe { results.Next(2000, &mut objects, &mut returned) };
        if hr.is_err() || returned == 0 {
            return None;
        }
        let object = objects[0].as_ref()?;
        let property = BSTR::from("CurrentTemperature");
        let mut value = VARIANT::default();
        unsafe { object.Get(&property, 0, &mut value, None, None) }.ok()?;
        let tenths = match unsafe { value.Anonymous.Anonymous.vt } {
            VT_UI4 => (unsafe { value.Anonymous.Anonymous.Anonymous.ulVal }) as f64,
            VT_I4 => (unsafe { value.Anonymous.Anonymous.Anonymous.lVal }) as f64,
            _ => return None,
        };
        kelvin_tenths_to_celsius(tenths)
    })();
    unsafe { CoUninitialize() };
    result
}

#[cfg(test)]
mod tests {
    use super::{
        clamp_percent, exe_name, filetime_u64, kelvin_tenths_to_celsius, process_cpu_percent,
        rank_processes, should_skip, ProcessStat,
    };

    #[test]
    fn filetime_halves_are_joined_without_losing_the_high_bits() {
        assert_eq!(filetime_u64(2, 1), 0x0000_0001_0000_0002);
        assert_eq!(filetime_u64(u32::MAX, 0), u32::MAX as u64);
        assert_eq!(filetime_u64(0, u32::MAX), (u32::MAX as u64) << 32);
    }

    #[test]
    fn percentages_never_leave_the_zero_to_hundred_range() {
        assert_eq!(clamp_percent(42.5), Some(42.5));
        assert_eq!(clamp_percent(-3.0), Some(0.0));
        assert_eq!(clamp_percent(180.0), Some(100.0));
        assert_eq!(clamp_percent(f64::NAN), None);
        assert_eq!(clamp_percent(f64::INFINITY), None);
    }

    #[test]
    fn acpi_kelvin_tenths_become_celsius() {
        let warm = kelvin_tenths_to_celsius(3131.5).unwrap();
        assert!((warm - 40.0).abs() < 1e-9, "{warm}");
        assert_eq!(kelvin_tenths_to_celsius(2931.5), Some(20.0));
        assert_eq!(kelvin_tenths_to_celsius(0.0), None);
        assert_eq!(kelvin_tenths_to_celsius(f64::NAN), None);
    }

    #[test]
    fn a_process_share_is_a_clamped_fraction_of_system_time() {
        assert_eq!(process_cpu_percent(25, 100), 25.0);
        assert_eq!(process_cpu_percent(0, 100), 0.0);
        assert_eq!(process_cpu_percent(400, 100), 100.0);
        assert_eq!(process_cpu_percent(10, 0), 0.0);
    }

    #[test]
    fn process_names_drop_the_exe_suffix_and_the_boring_rows_go() {
        assert_eq!(exe_name(&['c' as u16, 'o' as u16, 'd' as u16, 'e' as u16, '.' as u16, 'e' as u16, 'x' as u16, 'e' as u16, 0]), "code");
        assert_eq!(exe_name(&['I' as u16, 'd' as u16, 'l' as u16, 'e' as u16, 0]), "Idle");
        assert!(should_skip(0, 99, "Idle"));
        assert!(should_skip(4, 99, "System"));
        assert!(should_skip(99, 99, "coucou"));
        assert!(should_skip(12, 99, ""));
        assert!(!should_skip(12, 99, "code"));
    }

    #[test]
    fn the_process_view_keeps_only_the_busiest_three() {
        let row = |pid, cpu, ram| ProcessStat {
            pid,
            name: format!("p{pid}"),
            cpu_percent: cpu,
            ram_bytes: ram,
        };
        let ranked = rank_processes(vec![
            row(1, 5.0, 90),
            row(2, 40.0, 10),
            row(3, 40.0, 20),
            row(4, 1.0, 1000),
        ]);
        assert_eq!(ranked.iter().map(|p| p.pid).collect::<Vec<_>>(), vec![3, 2, 1]);
    }
}
