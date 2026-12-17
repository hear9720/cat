use crate::AppState;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, Size, State};

pub const AQUARIUM_WINDOW_LABEL: &str = "aquarium";
pub const AQUARIUM_BASE_LOGICAL_W: f64 = 472.0;
pub const AQUARIUM_BASE_LOGICAL_H: f64 = 364.0;
pub const AQUARIUM_MIN_USER_SCALE: f64 = 0.62;
pub const AQUARIUM_MAX_USER_SCALE: f64 = 1.65;

pub fn clamp_user_scale(v: f64) -> f64 {
    if v.is_finite() && v > 0.0 {
        v.clamp(AQUARIUM_MIN_USER_SCALE, AQUARIUM_MAX_USER_SCALE)
    } else {
        1.0
    }
}

pub fn extract_user_scale_from_snapshot(snapshot: &Option<serde_json::Value>) -> f64 {
    snapshot
        .as_ref()
        .and_then(|v| v.get("userScale"))
        .and_then(|v| v.as_f64())
        .map(clamp_user_scale)
        .unwrap_or(1.0)
}

static AQUARIUM_IO_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static NEXT_WRITE_ID: AtomicUsize = AtomicUsize::new(0);
static PROGRAMMATIC_MOVE: AtomicBool = AtomicBool::new(false);

fn io_lock() -> &'static Mutex<()> {
    AQUARIUM_IO_LOCK.get_or_init(|| Mutex::new(()))
}

pub fn aquarium_path() -> PathBuf {
    crate::config::app_data_dir().join("aquarium.json")
}

pub fn load_aquarium_state() -> Option<serde_json::Value> {
    let _guard = io_lock().lock().ok()?;
    let path = aquarium_path();
    let raw = fs::read_to_string(&path).ok()?;
    serde_json::from_str::<serde_json::Value>(&raw).ok()
}

pub fn save_aquarium_state(snapshot: &serde_json::Value) -> Result<serde_json::Value, String> {
    let _guard = io_lock().lock().map_err(|e| e.to_string())?;
    let path = aquarium_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let write_id = NEXT_WRITE_ID.fetch_add(1, Ordering::Relaxed);
    let mut tmp_os = path.as_os_str().to_os_string();
    tmp_os.push(format!(".{}.{write_id}.tmp", std::process::id()));
    let tmp_path = PathBuf::from(tmp_os);

    let bytes = serde_json::to_vec_pretty(snapshot).map_err(|e| e.to_string())?;
    {
        let mut f = fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
        f.write_all(&bytes).map_err(|e| e.to_string())?;
        let _ = f.sync_all();
    }
    if fs::rename(&tmp_path, &path).is_err() {
        let _ = fs::copy(&tmp_path, &path);
        let _ = fs::remove_file(&tmp_path);
    }
    Ok(snapshot.clone())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AquariumDockInfo {
    pub open: bool,
    pub docked: bool,
    pub dock_side: String,
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AquariumRectInfo {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
    pub docked: bool,
    pub dock_side: String,
    pub user_scale: f64,
    pub base_logical_w: f64,
    pub base_logical_h: f64,
}

/// Computes logical `(width, height)` for the aquarium window proportionally scaled to KuroCat's
/// height and the user's custom resize multiplier while strictly locking aspect ratio `472:364`.
pub fn aquarium_logical_size(scale: f64, user_scale: f64) -> (f64, f64) {
    let pet_factor = scale.clamp(0.75, 1.32);
    let user_factor = clamp_user_scale(user_scale);
    let factor = (pet_factor * user_factor).clamp(0.58, 1.75);
    let w = (AQUARIUM_BASE_LOGICAL_W * factor).round();
    let h = (w * (AQUARIUM_BASE_LOGICAL_H / AQUARIUM_BASE_LOGICAL_W)).round();
    (w, h)
}

/// Computes the physical `(ax, ay, dock_side)` for the floating aquarium beside the cat window:
/// - When KuroCat is in the LEFT half / near the LEFT screen edge -> prefers docking on the RIGHT.
/// - When KuroCat is in the RIGHT half / near the RIGHT screen edge -> prefers docking on the LEFT.
/// - Falls back to the opposite side if the preferred side lacks horizontal room, always clamped
///   inside `work_area` and bottom-aligned with KuroCat's desk baseline.
pub fn compute_aquarium_dock_pos(
    pet_rect: (i32, i32, i32, i32),
    work_area: (i32, i32, i32, i32),
    aq_size: (i32, i32),
    gap: i32,
    pad: i32,
) -> (i32, i32, &'static str) {
    let (px, py, pw, ph) = pet_rect;
    let (wx, wy, ww, wh) = work_area;
    let (aw, ah) = aq_size;

    let min_x = wx + pad;
    let max_x = (wx + ww - aw - pad).max(min_x);
    let min_y = wy + pad;
    let max_y = (wy + wh - ah - pad).max(min_y);

    let pet_center_x = px + pw / 2;
    let work_center_x = wx + ww / 2;
    let prefer_right = pet_center_x <= work_center_x;

    let space_left = (px - gap) - min_x;
    let space_right = (wx + ww - pad) - (px + pw + gap);

    let right_x = (px + pw + gap).clamp(min_x, max_x);
    let left_x = (px - aw - gap).clamp(min_x, max_x);
    let ay = (py + ph - ah).clamp(min_y, max_y);

    if prefer_right {
        if space_right >= aw {
            return (right_x, ay, "right");
        }
        if space_left >= aw {
            return (left_x, ay, "left");
        }
        if space_right >= space_left {
            return (right_x, ay, "right");
        }
        return (left_x, ay, "left");
    }

    if space_left >= aw {
        return (left_x, ay, "left");
    }
    if space_right >= aw {
        return (right_x, ay, "right");
    }
    if space_left >= space_right {
        (left_x, ay, "left")
    } else {
        (right_x, ay, "right")
    }
}

fn current_aquarium_geometry(app: &AppHandle, override_scale: Option<f64>) -> Option<(i32, i32, &'static str, f64, f64, f64)> {
    let (pet_rect, work_area, sf) = crate::current_pet_rect_and_monitor(app)?;
    let state = app.state::<AppState>();
    let scale = override_scale.unwrap_or_else(|| {
        state
            .settings
            .lock()
            .map(|s| s.scale)
            .unwrap_or(1.0)
    });
    let user_scale = state
        .aquarium_custom_scale
        .lock()
        .map(|u| clamp_user_scale(*u))
        .unwrap_or(1.0);
    let (lw, lh) = aquarium_logical_size(scale, user_scale);
    let aw = (lw * sf).round() as i32;
    let ah = (lh * sf).round() as i32;
    // Slight negative horizontal gap snuggles the tank beside KuroCat's desk while clearing the transparent margin.
    let gap = (-10.0 * sf).round() as i32;
    let pad = (8.0 * sf).round() as i32;
    let (ax, ay, side) = compute_aquarium_dock_pos(pet_rect, work_area, (aw, ah), gap, pad);
    Some((ax, ay, side, lw, lh, sf))
}

/// Returns the side (`"left"` or `"right"`) currently occupied by the docked open aquarium,
/// so the right-click context menu can open on the opposite side and avoid covering the tank.
pub fn docked_side_if_open(app: &AppHandle) -> Option<String> {
    let state = app.state::<AppState>();
    if !state.aquarium_open.load(Ordering::Acquire) || !state.aquarium_docked.load(Ordering::Acquire) {
        return None;
    }
    app.get_webview_window(AQUARIUM_WINDOW_LABEL)?;
    state
        .aquarium_dock_side
        .lock()
        .ok()
        .map(|s| s.clone())
}

fn apply_programmatic_position(win: &tauri::WebviewWindow, x: i32, y: i32) {
    PROGRAMMATIC_MOVE.store(true, Ordering::Release);
    let _ = win.set_position(PhysicalPosition::new(x, y));
    PROGRAMMATIC_MOVE.store(false, Ordering::Release);
}

fn build_dock_info(app: &AppHandle, x: i32, y: i32, side: &str) -> AquariumDockInfo {
    let state = app.state::<AppState>();
    AquariumDockInfo {
        open: state.aquarium_open.load(Ordering::Acquire),
        docked: state.aquarium_docked.load(Ordering::Acquire),
        dock_side: side.to_string(),
        x,
        y,
    }
}

/// Repositions the aquarium window next to KuroCat when `aquarium_docked` is true.
/// Safe to call from `main`'s `WindowEvent::Moved`, `Resized`, or scale changes.
pub fn sync_if_docked(app: &AppHandle, override_scale: Option<f64>) -> Option<AquariumDockInfo> {
    let state = app.state::<AppState>();
    if !state.aquarium_open.load(Ordering::Acquire) || !state.aquarium_docked.load(Ordering::Acquire) {
        return None;
    }
    let aq_win = app.get_webview_window(AQUARIUM_WINDOW_LABEL)?;
    let (ax, ay, side, lw, lh, _sf) = current_aquarium_geometry(app, override_scale)?;

    let prev_side = {
        let mut s = state.aquarium_dock_side.lock().unwrap();
        let prev = s.clone();
        *s = side.to_string();
        prev
    };

    let needs_resize = match aq_win.inner_size() {
        Ok(sz) => {
            let target_w = (lw * _sf).round() as i32;
            let target_h = (lh * _sf).round() as i32;
            (sz.width as i32 - target_w).abs() > 2 || (sz.height as i32 - target_h).abs() > 2
        }
        Err(_) => override_scale.is_some(),
    };
    if override_scale.is_some() || needs_resize {
        let _ = aq_win.set_size(Size::Logical(LogicalSize::new(lw, lh)));
    }

    let needs_move = match aq_win.outer_position() {
        Ok(cur) => (cur.x - ax).abs() > 1 || (cur.y - ay).abs() > 1,
        Err(_) => true,
    };
    if needs_move {
        apply_programmatic_position(&aq_win, ax, ay);
    }

    let info = build_dock_info(app, ax, ay, side);
    if prev_side != side || override_scale.is_some() {
        let _ = app.emit("kuro-aquarium-dock", &info);
    }
    Some(info)
}

pub fn sync_visibility(app: &AppHandle, visible: bool) {
    let state = app.state::<AppState>();
    if !state.aquarium_open.load(Ordering::Acquire) {
        return;
    }
    if let Some(win) = app.get_webview_window(AQUARIUM_WINDOW_LABEL) {
        if visible {
            let _ = sync_if_docked(app, None);
            let _ = win.show();
            let (on_top, yield_fs) = state
                .settings
                .lock()
                .map(|s| (s.always_on_top, s.yield_on_fullscreen))
                .unwrap_or((true, false));
            sync_always_on_top(app, on_top, yield_fs);
        } else {
            let _ = win.hide();
        }
    }
}

pub fn sync_always_on_top(
    app: &AppHandle,
    on_top: bool,
    #[allow(unused_variables)] yield_on_fullscreen: bool,
) {
    if let Some(win) = app.get_webview_window(AQUARIUM_WINDOW_LABEL) {
        #[cfg(target_os = "macos")]
        {
            crate::macos_window::configure_fullscreen(&win, on_top, yield_on_fullscreen);
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = win.set_always_on_top(on_top);
        }
    }
}

pub fn destroy_for_shutdown(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(AQUARIUM_WINDOW_LABEL) {
        let _ = win.destroy();
    }
}

#[tauri::command]
pub async fn open_aquarium_window(app: AppHandle) -> Result<AquariumDockInfo, String> {
    struct ResetFlag(Arc<AtomicBool>);
    impl Drop for ResetFlag {
        fn drop(&mut self) {
            self.0.store(false, Ordering::Release);
        }
    }

    let Some((ax, ay, side, lw, lh, _sf)) = current_aquarium_geometry(&app, None) else {
        return Err("aquarium geometry unavailable (main window not ready)".into());
    };

    let (on_top, yield_fs) = app
        .state::<AppState>()
        .settings
        .lock()
        .map(|s| (s.always_on_top, s.yield_on_fullscreen))
        .unwrap_or((true, false));

    let aq_win = if let Some(existing) = app.get_webview_window(AQUARIUM_WINDOW_LABEL) {
        existing
    } else {
        let creating_flag = app.state::<AppState>().aquarium_creating.clone();
        if creating_flag
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            let info = build_dock_info(&app, ax, ay, side);
            return Ok(info);
        }
        let _reset_guard = ResetFlag(creating_flag);

        if let Some(existing) = app.get_webview_window(AQUARIUM_WINDOW_LABEL) {
            existing
        } else {
            #[cfg(windows)]
            let use_transparent = !crate::win_needs_win7_ulw();
            #[cfg(not(windows))]
            let use_transparent = true;

            let created = tauri::WebviewWindowBuilder::new(
                &app,
                AQUARIUM_WINDOW_LABEL,
                tauri::WebviewUrl::App("aquarium.html".into()),
            )
            .title("KuroCat Aquarium")
            .inner_size(lw, lh)
            .decorations(false)
            .resizable(false)
            .transparent(use_transparent)
            .shadow(false)
            .always_on_top(on_top)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .additional_browser_args(crate::WEBVIEW_BROWSER_ARGS)
            .build()
            .map_err(|err| {
                eprintln!("[kurocat] open_aquarium_window: failed to build aquarium window: {err}");
                err.to_string()
            })?;

            #[cfg(windows)]
            crate::win_apply_webview_low_memory(&created);
            #[cfg(target_os = "macos")]
            {
                crate::macos_window::apply_webview_low_memory(&created);
                crate::macos_window::configure_fullscreen(&created, on_top, yield_fs);
            }
            #[cfg(target_os = "linux")]
            {
                let _ = crate::linux_webview::configure_transparent_webview(
                    &created,
                    std::sync::Arc::new(AtomicBool::new(false)),
                );
                crate::linux_webview::apply_low_memory(&created);
            }

            let app_ev = app.clone();
            created.on_window_event(move |event| match event {
                tauri::WindowEvent::Moved(pos) => {
                    if !PROGRAMMATIC_MOVE.load(Ordering::Acquire) {
                        let state = app_ev.state::<AppState>();
                        if !state.aquarium_docked.load(Ordering::Acquire) {
                            *state.aquarium_free_pos.lock().unwrap() = Some((pos.x, pos.y));
                        }
                    }
                }
                tauri::WindowEvent::Destroyed => {
                    let state = app_ev.state::<AppState>();
                    state.aquarium_open.store(false, Ordering::Release);
                    let _ = app_ev.emit("kuro-aquarium-visibility", false);
                }
                _ => {}
            });

            created
        }
    };

    let state = app.state::<AppState>();
    state.aquarium_open.store(true, Ordering::Release);

    let docked = state.aquarium_docked.load(Ordering::Acquire);
    let (target_x, target_y) = if docked {
        (ax, ay)
    } else if let Some((fx, fy)) = *state.aquarium_free_pos.lock().unwrap() {
        (fx, fy)
    } else {
        state.aquarium_docked.store(true, Ordering::Release);
        (ax, ay)
    };

    *state.aquarium_dock_side.lock().unwrap() = side.to_string();
    let _ = aq_win.set_size(Size::Logical(LogicalSize::new(lw, lh)));
    apply_programmatic_position(&aq_win, target_x, target_y);
    sync_always_on_top(&app, on_top, yield_fs);

    let should_show = !state.paused_guard.load(Ordering::Acquire)
        && !state
            .settings
            .lock()
            .map(|s| crate::should_hide_desktop_pet(&s))
            .unwrap_or(false);
    if should_show {
        let _ = aq_win.show();
    }

    let info = build_dock_info(&app, target_x, target_y, side);
    let _ = app.emit("kuro-aquarium-visibility", true);
    let _ = app.emit("kuro-aquarium-dock", &info);
    Ok(info)
}

#[tauri::command]
pub fn close_aquarium_window(app: AppHandle) {
    let state = app.state::<AppState>();
    state.aquarium_open.store(false, Ordering::Release);
    if let Some(win) = app.get_webview_window(AQUARIUM_WINDOW_LABEL) {
        let _ = win.hide();
    }
    let _ = app.emit("kuro-aquarium-visibility", false);
}

#[tauri::command]
pub fn aquarium_sync_dock(app: AppHandle) -> Option<AquariumDockInfo> {
    sync_if_docked(&app, None)
}

#[tauri::command]
pub fn aquarium_snap_to_pet(app: AppHandle) -> Option<AquariumDockInfo> {
    let state = app.state::<AppState>();
    state.aquarium_docked.store(true, Ordering::Release);
    *state.aquarium_free_pos.lock().unwrap() = None;
    let info = sync_if_docked(&app, None)?;
    let _ = app.emit("kuro-aquarium-dock", &info);
    Some(info)
}

#[tauri::command]
pub fn start_aquarium_drag(app: AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    state.aquarium_docked.store(false, Ordering::Release);
    let Some(win) = app.get_webview_window(AQUARIUM_WINDOW_LABEL) else {
        return Err("aquarium window not open".into());
    };
    win.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn aquarium_finish_drag(app: AppHandle) -> Option<AquariumDockInfo> {
    let win = app.get_webview_window(AQUARIUM_WINDOW_LABEL)?;
    let cur = win.outer_position().ok()?;
    let (ideal_x, ideal_y, side, _lw, _lh, sf) = current_aquarium_geometry(&app, None)?;
    let snap_dx = (64.0 * sf).round() as i32;
    let snap_dy = (92.0 * sf).round() as i32;
    let state = app.state::<AppState>();

    let info = if (cur.x - ideal_x).abs() <= snap_dx && (cur.y - ideal_y).abs() <= snap_dy {
        state.aquarium_docked.store(true, Ordering::Release);
        *state.aquarium_free_pos.lock().unwrap() = None;
        *state.aquarium_dock_side.lock().unwrap() = side.to_string();
        apply_programmatic_position(&win, ideal_x, ideal_y);
        build_dock_info(&app, ideal_x, ideal_y, side)
    } else {
        state.aquarium_docked.store(false, Ordering::Release);
        *state.aquarium_free_pos.lock().unwrap() = Some((cur.x, cur.y));
        *state.aquarium_dock_side.lock().unwrap() = side.to_string();
        build_dock_info(&app, cur.x, cur.y, side)
    };
    let _ = app.emit("kuro-aquarium-dock", &info);
    Some(info)
}

#[tauri::command]
pub fn aquarium_get_dock_info(app: AppHandle) -> AquariumDockInfo {
    let state = app.state::<AppState>();
    let side = state
        .aquarium_dock_side
        .lock()
        .map(|s| s.clone())
        .unwrap_or_else(|_| "right".to_string());
    let (x, y) = app
        .get_webview_window(AQUARIUM_WINDOW_LABEL)
        .and_then(|w| w.outer_position().ok())
        .map(|p| (p.x, p.y))
        .unwrap_or((0, 0));
    build_dock_info(&app, x, y, &side)
}

#[tauri::command]
pub fn aquarium_get_state(state: State<'_, AppState>) -> Option<serde_json::Value> {
    let mut guard = state.aquarium_snapshot.lock().unwrap();
    if guard.is_none() {
        *guard = load_aquarium_state();
    }
    guard.clone()
}

#[tauri::command]
pub fn aquarium_get_rect(app: AppHandle) -> Option<AquariumRectInfo> {
    let win = app.get_webview_window(AQUARIUM_WINDOW_LABEL)?;
    let pos = win.outer_position().ok()?;
    let sz = win.outer_size().ok()?;
    let sf = win.scale_factor().unwrap_or(1.0);
    let state = app.state::<AppState>();
    let docked = state.aquarium_docked.load(Ordering::Acquire);
    let dock_side = state
        .aquarium_dock_side
        .lock()
        .map(|s| s.clone())
        .unwrap_or_else(|_| "right".to_string());
    let user_scale = state
        .aquarium_custom_scale
        .lock()
        .map(|u| clamp_user_scale(*u))
        .unwrap_or(1.0);
    let pet_scale = state.settings.lock().map(|s| s.scale).unwrap_or(1.0);
    let (base_logical_w, base_logical_h) = aquarium_logical_size(pet_scale, 1.0);
    Some(AquariumRectInfo {
        x: pos.x,
        y: pos.y,
        width: sz.width,
        height: sz.height,
        scale_factor: sf,
        docked,
        dock_side,
        user_scale,
        base_logical_w,
        base_logical_h,
    })
}

#[tauri::command]
pub fn aquarium_resize_proportional(
    app: AppHandle,
    user_scale: f64,
    free_x: Option<i32>,
    free_y: Option<i32>,
) -> Option<AquariumDockInfo> {
    let clamped = clamp_user_scale(user_scale);
    let state = app.state::<AppState>();
    *state.aquarium_custom_scale.lock().unwrap() = clamped;
    let win = app.get_webview_window(AQUARIUM_WINDOW_LABEL)?;

    if state.aquarium_docked.load(Ordering::Acquire) {
        return sync_if_docked(&app, None);
    }

    let pet_scale = state.settings.lock().map(|s| s.scale).unwrap_or(1.0);
    let (lw, lh) = aquarium_logical_size(pet_scale, clamped);
    let _ = win.set_size(Size::Logical(LogicalSize::new(lw, lh)));
    if let (Some(x), Some(y)) = (free_x, free_y) {
        *state.aquarium_free_pos.lock().unwrap() = Some((x, y));
        apply_programmatic_position(&win, x, y);
        let side = state
            .aquarium_dock_side
            .lock()
            .map(|s| s.clone())
            .unwrap_or_else(|_| "right".to_string());
        return Some(build_dock_info(&app, x, y, &side));
    }
    Some(aquarium_get_dock_info(app))
}

#[tauri::command]
pub fn aquarium_sync_state(
    app: AppHandle,
    state: State<'_, AppState>,
    snapshot: serde_json::Value,
) -> serde_json::Value {
    let canonical = save_aquarium_state(&snapshot).unwrap_or(snapshot);
    let next_user_scale = extract_user_scale_from_snapshot(&Some(canonical.clone()));
    *state.aquarium_custom_scale.lock().unwrap() = next_user_scale;
    *state.aquarium_snapshot.lock().unwrap() = Some(canonical.clone());
    let _ = app.emit("kuro-aquarium-state", canonical.clone());
    canonical
}

#[tauri::command]
pub fn aquarium_emit_catch(app: AppHandle, payload: serde_json::Value) {
    if let Some(win) = app.get_webview_window(AQUARIUM_WINDOW_LABEL) {
        let _ = win.emit("kuro-aquarium-catch", payload);
    }
}

#[tauri::command]
pub fn aquarium_feed_treat_from_tank(app: AppHandle, flavor: String) {
    let clean = match flavor.trim().to_ascii_lowercase().as_str() {
        "salmon" => "salmon",
        "lobster" => "lobster",
        _ => "chicken",
    };
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.emit("kuro-aquarium-feed-treat", clean);
    }
}

#[tauri::command]
pub fn aquarium_exchange_treat_delta(app: AppHandle, deltas: serde_json::Value) {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.emit("kuro-aquarium-treat-delta", deltas);
    }
}

#[cfg(test)]
mod tests {
    use super::{aquarium_logical_size, compute_aquarium_dock_pos};

    #[test]
    fn docks_right_when_cat_is_at_left_screen_edge() {
        let work = (0, 0, 1920, 1030);
        let pet = (12, 580, 420, 440);
        let aq = (384, 296);
        let (ax, ay, side) = compute_aquarium_dock_pos(pet, work, aq, -10, 8);
        assert_eq!(side, "right");
        assert_eq!(ax, 12 + 420 - 10);
        assert_eq!(ay, 580 + 440 - 296);
    }

    #[test]
    fn flips_left_when_cat_is_at_right_screen_edge() {
        let work = (0, 0, 1920, 1030);
        let pet = (1490, 580, 420, 440);
        let aq = (384, 296);
        let (ax, ay, side) = compute_aquarium_dock_pos(pet, work, aq, -10, 8);
        assert_eq!(side, "left");
        assert_eq!(ax, 1490 - 384 + 10);
        assert_eq!(ay, 580 + 440 - 296);
    }

    #[test]
    fn flips_smoothly_across_screen_midline() {
        let work = (0, 0, 1920, 1030);
        let aq = (384, 296);
        let (_, _, left_half_side) = compute_aquarium_dock_pos((300, 500, 420, 440), work, aq, -10, 8);
        let (_, _, right_half_side) = compute_aquarium_dock_pos((1100, 500, 420, 440), work, aq, -10, 8);
        assert_eq!(left_half_side, "right");
        assert_eq!(right_half_side, "left");
    }

    #[test]
    fn clamps_to_work_area_on_narrow_monitor() {
        let work = (0, 0, 800, 600);
        let pet = (10, 200, 320, 340);
        let aq = (384, 296);
        let (ax, ay, side) = compute_aquarium_dock_pos(pet, work, aq, -10, 8);
        assert_eq!(side, "right");
        assert!(ax >= 8 && ax + aq.0 <= 800 - 8);
        assert!(ay >= 8 && ay + aq.1 <= 600 - 8);
    }

    #[test]
    fn logical_size_scales_and_clamps_reasonably() {
        assert_eq!(aquarium_logical_size(1.0, 1.0), (472.0, 364.0));
        let (sw, sh) = aquarium_logical_size(0.3, 1.0);
        assert!(sw >= 340.0 && sh >= 260.0);
        let (lw, lh) = aquarium_logical_size(1.5, 1.0);
        assert!(lw <= 640.0 && lh <= 500.0);
        let (uw, uh) = aquarium_logical_size(1.0, 1.25);
        let aspect = uw / uh;
        assert!((aspect - (472.0 / 364.0)).abs() < 0.02);
    }
}
