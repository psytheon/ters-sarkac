# -*- coding: utf-8 -*-
"""Ters sarkaç modeli için bağımsız SciPy doğrulama ve rapor grafik üretimi.

TypeScript çekirdeğinin dışa aktardığı `verification/ts_results.json` verilerini
SciPy/NumPy ile bağımsız olarak yeniden hesaplayıp karşılaştırır, özet sonuçları
`verification/results.json` dosyasına yazar ve `report/figures/` altına 300 dpi
rapor grafiklerini üretir.
"""

from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from scipy import linalg, optimize, signal
from scipy.integrate import solve_ivp


# ---------------------------------------------------------------------------
# Yollar, sabitler ve grafik biçemi
# ---------------------------------------------------------------------------

ROOT = Path(__file__).resolve().parent.parent
TS_RESULTS_PATH = ROOT / "verification" / "ts_results.json"
OUT_RESULTS_PATH = ROOT / "verification" / "results.json"
FIG_DIR = ROOT / "report" / "figures"

RAIL = 1.2  # Rayın yarı uzunluğu [m]

COLOR_PID = "#B07A10"
COLOR_LQR = "#1F6FB0"
COLOR_SINGLE = "#A3263A"
COLOR_INK = "#1B2A2C"
COLOR_GRID = "#8A999B"
LW = 1.6
FIG_W_IN = 16.0 / 2.54  # 16 cm

# Doğrulama eşikleri
TOL_K = 1e-6
TOL_POLE = 1e-4
TOL_BODE_MAG_DB = 1e-2
TOL_BODE_PHASE_DEG = 1e-1
TOL_TRAJ_TH_DEG = 1e-2
TOL_TRAJ_X_MM = 1e-1


def configure_matplotlib() -> None:
    import locale
    for name in ("tr_TR.UTF-8", "Turkish_Türkiye.1254", "tr-TR"):
        try:
            locale.setlocale(locale.LC_NUMERIC, name)
            plt.rcParams["axes.formatter.use_locale"] = True
            break
        except locale.Error:
            pass
    plt.rcParams.update(
        {
            "font.family": "DejaVu Sans",
            "font.size": 9.0,
            "axes.labelsize": 9.0,
            "axes.edgecolor": COLOR_INK,
            "axes.labelcolor": COLOR_INK,
            "axes.linewidth": 0.8,
            "axes.facecolor": "white",
            "figure.facecolor": "white",
            "savefig.facecolor": "white",
            "xtick.color": COLOR_INK,
            "ytick.color": COLOR_INK,
            "xtick.labelsize": 8.5,
            "ytick.labelsize": 8.5,
            "legend.fontsize": 8.5,
            "legend.frameon": False,
            "text.color": COLOR_INK,
            "lines.linewidth": LW,
            "grid.color": COLOR_GRID,
            "grid.alpha": 0.28,
            "grid.linewidth": 0.6,
            "grid.linestyle": "-",
            "axes.spines.top": False,
            "axes.spines.right": False,
        }
    )


def style_axis(ax: plt.Axes) -> None:
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.grid(True, which="major", color=COLOR_GRID, alpha=0.28, linewidth=0.6)


# ---------------------------------------------------------------------------
# Fiziksel model ve bağımsız SciPy hesaplamaları
# ---------------------------------------------------------------------------


def wrap_scalar(angle: float) -> float:
    return math.atan2(math.sin(angle), math.cos(angle))


def wrap_array(angles: np.ndarray) -> np.ndarray:
    return np.arctan2(np.sin(angles), np.cos(angles))


def linearize_plant(p: dict[str, float]) -> tuple[np.ndarray, np.ndarray]:
    """Dik denge noktası (theta = 0) etrafında doğrusallaştırılmış (A, B)."""
    M, m, l, b, c, g = p["M"], p["m"], p["l"], p["b"], p["c"], p["g"]
    ml = m * l
    J = (m * l * l) / 3.0 + ml * l
    Mt = M + m
    D = Mt * J - ml * ml

    A = np.array(
        [
            [0.0, 1.0, 0.0, 0.0],
            [0.0, (-J * b) / D, (-ml * ml * g) / D, (ml * c) / D],
            [0.0, 0.0, 0.0, 1.0],
            [0.0, (ml * b) / D, (Mt * ml * g) / D, (-Mt * c) / D],
        ],
        dtype=float,
    )
    B = np.array([[0.0], [J / D], [0.0], [-ml / D]], dtype=float)
    return A, B


def compute_lqr_gain(
    A: np.ndarray, B: np.ndarray, lqr_w: dict[str, float]
) -> np.ndarray:
    """Sürekli zamanlı Riccati denklemini SciPy ile çözerek K kazancını bulur."""
    Q = np.diag([lqr_w["qx"], lqr_w["qv"], lqr_w["qth"], lqr_w["qw"]]).astype(float)
    R = np.array([[float(lqr_w["r"])]], dtype=float)
    P = linalg.solve_continuous_are(A, B, Q, R)
    K = np.linalg.solve(R, B.T @ P).ravel()
    return K


def build_loop_matrices(
    A: np.ndarray,
    B: np.ndarray,
    mode: str,
    cfg: dict[str, Any],
    K_lqr: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Kapalı çevrimi u = -K z biçiminde (A_sys, B_sys, K_vec) olarak döndürür."""
    if mode == "none":
        return A, B, np.zeros(4, dtype=float)
    if mode == "lqr":
        return A, B, K_lqr.copy()
    if mode == "pid":
        pid = cfg["pid"]
        kp, ki, kd = pid["kp"], pid["ki"], pid["kd"]
        kpx, kdx = pid["kpx"], pid["kdx"]
        A_aug = np.zeros((5, 5), dtype=float)
        A_aug[:4, :4] = A
        A_aug[4, :4] = [kpx, kdx, 1.0, 0.0]
        B_aug = np.zeros((5, 1), dtype=float)
        B_aug[:4, 0] = B[:, 0]
        K_pid = np.array([-kp * kpx, -kp * kdx, -kp, -kd, -ki], dtype=float)
        return A_aug, B_aug, K_pid
    raise ValueError(f"Bilinmeyen mod: {mode}")


def match_poles_max_diff(
    poles_py: np.ndarray, ts_poles_raw: list[dict[str, float]]
) -> float:
    """İki kutup kümesini en küçük mesafe eşleştirmesiyle karşılaştırır."""
    poles_ts = np.array(
        [complex(q["re"], q["im"]) for q in ts_poles_raw], dtype=complex
    )
    if poles_py.shape != poles_ts.shape:
        raise ValueError(
            f"Kutup sayıları uyuşmuyor: SciPy={poles_py.size}, TS={poles_ts.size}"
        )
    cost = np.abs(poles_py[:, None] - poles_ts[None, :])
    row_ind, col_ind = optimize.linear_sum_assignment(cost)
    return float(np.max(cost[row_ind, col_ind]))


def compare_bode(
    A_sys: np.ndarray,
    B_sys: np.ndarray,
    C_row: np.ndarray,
    ts_bode: dict[str, list[float]],
) -> tuple[float, float]:
    """scipy.signal.bode çıktısını TS Bode eğrisiyle (faz mod 360) karşılaştırır."""
    w = np.asarray(ts_bode["w"], dtype=float)
    mag_ts = np.asarray(ts_bode["mag"], dtype=float)
    phase_ts = np.asarray(ts_bode["phase"], dtype=float)

    sys_ss = signal.StateSpace(A_sys, B_sys, C_row.reshape(1, -1), np.zeros((1, 1)))
    _, mag_py, phase_py = signal.bode(sys_ss, w=w)

    mag_err = float(np.max(np.abs(mag_py - mag_ts)))
    phase_diff = (phase_py - phase_ts + 180.0) % 360.0 - 180.0
    phase_err = float(np.max(np.abs(phase_diff)))
    return mag_err, phase_err


def simulate_nonlinear(
    p: dict[str, float],
    cfg: dict[str, Any],
    mode: str,
    K_lqr: np.ndarray,
    s0: list[float],
    n_steps: int,
    push: tuple[float, float, float] | None = None,
) -> dict[str, np.ndarray]:
    """Doğrusal olmayan ODE'yi 5 ms ZOH aralıklarında DOP853 ile parçalı çözer."""
    M, m, l, b, c, g = p["M"], p["m"], p["l"], p["b"], p["c"], p["g"]
    ml = m * l
    J = (m * l * l) / 3.0 + ml * l
    Mt = M + m
    Mt_J = Mt * J
    ml2 = ml * ml
    mlg = ml * g
    two_l = 2.0 * l

    Ts = float(cfg["Ts"])
    u_max = float(cfg["uMax"])
    x_ref = float(cfg["xRef"])
    pid = cfg["pid"]
    kp, ki, kd = float(pid["kp"]), float(pid["ki"]), float(pid["kd"])
    kpx, kdx = float(pid["kpx"]), float(pid["kdx"])
    k0, k1, k2, k3 = (float(K_lqr[0]), float(K_lqr[1]), float(K_lqr[2]), float(K_lqr[3]))

    def rhs(_t: float, s: np.ndarray, F: float, Fd: float) -> list[float]:
        v = s[1]
        th = s[2]
        w = s[3]
        sn = math.sin(th)
        cs = math.cos(th)
        f1 = F + Fd - b * v + ml * w * w * sn
        f2 = mlg * sn - c * w + Fd * two_l * cs
        D = Mt_J - ml2 * cs * cs
        return [v, (J * f1 - ml * cs * f2) / D, w, (Mt * f2 - ml * cs * f1) / D]

    t_out = np.empty(n_steps + 1, dtype=float)
    x_out = np.empty(n_steps + 1, dtype=float)
    th_out = np.empty(n_steps + 1, dtype=float)
    u_out = np.empty(n_steps + 1, dtype=float)

    state = [float(s0[0]), float(s0[1]), float(s0[2]), float(s0[3])]
    z = 0.0

    t_out[0] = 0.0
    x_out[0] = state[0]
    th_out[0] = wrap_scalar(state[2])
    u_out[0] = 0.0

    for k in range(n_steps):
        t_k = k * Ts
        x, v, th_raw, w = state
        th = wrap_scalar(th_raw)
        ex = x - x_ref

        if mode == "none":
            u = 0.0
        elif mode == "lqr":
            u_raw = -(k0 * ex + k1 * v + k2 * th + k3 * w)
            u = max(-u_max, min(u_max, u_raw))
        elif mode == "pid":
            e = th + kpx * ex + kdx * v
            u_raw = kp * e + ki * (z + e * Ts) + kd * w
            if abs(u_raw) < u_max:
                z += e * Ts
            u = max(-u_max, min(u_max, u_raw))
        else:
            raise ValueError(f"Doğrulama için desteklenmeyen mod: {mode}")

        if push is not None:
            t_p, f_p, d_p = push
            Fd = f_p if (t_k >= t_p - 1e-12 and t_k < t_p + d_p - 1e-12) else 0.0
        else:
            Fd = 0.0

        sol = solve_ivp(
            rhs,
            (t_k, t_k + Ts),
            state,
            method="DOP853",
            args=(u, Fd),
            rtol=1e-10,
            atol=1e-12,
        )
        if not sol.success:
            raise RuntimeError(f"solve_ivp başarısız ({mode}, t={t_k:.3f}s): {sol.message}")

        state = [
            float(sol.y[0, -1]),
            float(sol.y[1, -1]),
            float(sol.y[2, -1]),
            float(sol.y[3, -1]),
        ]

        if abs(state[0]) >= RAIL:
            side = 1.0 if state[0] > 0.0 else -1.0
            state[0] = side * RAIL
            if state[1] * side > 0.0:
                state[1] = 0.0

        t_out[k + 1] = (k + 1) * Ts
        x_out[k + 1] = state[0]
        th_out[k + 1] = wrap_scalar(state[2])
        u_out[k + 1] = u

    return {"t": t_out, "x": x_out, "th": th_out, "u": u_out}


# ---------------------------------------------------------------------------
# Rapor grafiklerinin üretimi
# ---------------------------------------------------------------------------


def save_fig(fig: plt.Figure, name: str) -> None:
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    fig.savefig(FIG_DIR / name, dpi=300, facecolor="white")
    plt.close(fig)


def plot_acik_cevrim(ts: dict[str, Any]) -> None:
    run = ts["runs"]["none"]
    t = np.asarray(run["t"], dtype=float)
    th_deg = np.degrees(np.unwrap(np.asarray(run["th"], dtype=float)))

    fig, ax = plt.subplots(figsize=(FIG_W_IN, 6.8 / 2.54), dpi=300, constrained_layout=True)
    style_axis(ax)
    ax.axhline(180.0, color=COLOR_INK, linestyle=":", linewidth=0.9, alpha=0.6, label="Alt denge (180°)")
    ax.plot(t, th_deg, color=COLOR_SINGLE, linewidth=LW, label="Açık çevrim (F = 0)")
    ax.set_xlabel("Zaman (s)")
    ax.set_ylabel("Sarkaç açısı θ (°)")
    ax.set_xlim(t[0], t[-1])
    ax.legend(loc="lower center", bbox_to_anchor=(0.5, 1.02), ncol=2, frameon=False)
    save_fig(fig, "fig_acik_cevrim.png")


def plot_kutup_sifir(
    open_poles: np.ndarray,
    closed_pid: np.ndarray,
    closed_lqr: np.ndarray,
) -> None:
    fig, (ax1, ax2) = plt.subplots(
        1, 2, figsize=(FIG_W_IN, 7.2 / 2.54), dpi=300, constrained_layout=True
    )

    for ax in (ax1, ax2):
        style_axis(ax)
        ax.axhline(0.0, color=COLOR_INK, linewidth=0.7, alpha=0.45)
        ax.axvline(0.0, color=COLOR_INK, linewidth=0.9, linestyle="--", alpha=0.65)
        ax.set_xlabel("Gerçel eksen Re(s) (1/s)")

    ax1.set_ylabel("Sanal eksen Im(s) (1/s)")

    # (a) Açık çevrim kutupları
    ax1.scatter(
        open_poles.real,
        open_poles.imag,
        marker="x",
        s=55,
        linewidths=1.8,
        color=COLOR_SINGLE,
        zorder=4,
        label="Açık çevrim kutupları",
    )
    re_max_1 = max(float(np.max(open_poles.real)), 1.0)
    re_min_1 = min(float(np.min(open_poles.real)), -1.0)
    pad_1 = 0.2 * (re_max_1 - re_min_1)
    ax1.set_xlim(re_min_1 - pad_1, re_max_1 + pad_1)
    im_lim_1 = max(float(np.max(np.abs(open_poles.imag))) * 1.4, 2.0)
    ax1.set_ylim(-im_lim_1, im_lim_1)
    ax1.axvspan(ax1.get_xlim()[0], 0.0, color=COLOR_LQR, alpha=0.07, zorder=0)
    ax1.text(0.03, 0.93, "(a) Açık çevrim", transform=ax1.transAxes, fontsize=8.5, fontweight="bold")
    ax1.legend(loc="lower center", bbox_to_anchor=(0.5, 1.02), ncol=1, frameon=False)

    # (b) Kapalı çevrim kutupları (PID ve LQR)
    ax2.scatter(
        closed_pid.real,
        closed_pid.imag,
        marker="^",
        s=48,
        color=COLOR_PID,
        zorder=4,
        label="PID kapalı çevrim",
    )
    ax2.scatter(
        closed_lqr.real,
        closed_lqr.imag,
        marker="o",
        s=44,
        color=COLOR_LQR,
        zorder=5,
        label="LQR kapalı çevrim",
    )
    all_cl = np.concatenate([closed_pid, closed_lqr])
    re_min_2 = float(np.min(all_cl.real))
    re_max_2 = max(float(np.max(all_cl.real)), 0.0)
    span_2 = max(re_max_2 - re_min_2, 2.0)
    ax2.set_xlim(re_min_2 - 0.15 * span_2, max(0.8, re_max_2 + 0.12 * span_2))
    im_lim_2 = max(float(np.max(np.abs(all_cl.imag))) * 1.35, 2.0)
    ax2.set_ylim(-im_lim_2, im_lim_2)
    ax2.axvspan(ax2.get_xlim()[0], 0.0, color=COLOR_LQR, alpha=0.07, zorder=0)
    ax2.text(0.03, 0.93, "(b) Kapalı çevrim", transform=ax2.transAxes, fontsize=8.5, fontweight="bold")
    ax2.legend(loc="lower center", bbox_to_anchor=(0.5, 1.02), ncol=2, frameon=False)

    save_fig(fig, "fig_kutup_sifir.png")


def plot_bode(ts: dict[str, Any]) -> None:
    b_pid = ts["analysis"]["pid"]["loopBode"]
    b_lqr = ts["analysis"]["lqr"]["loopBode"]
    w = np.asarray(b_lqr["w"], dtype=float)

    fig, (ax_mag, ax_ph) = plt.subplots(
        2, 1, sharex=True, figsize=(FIG_W_IN, 9.8 / 2.54), dpi=300, constrained_layout=True
    )
    style_axis(ax_mag)
    style_axis(ax_ph)

    ax_mag.axhline(0.0, color=COLOR_INK, linestyle=":", linewidth=0.9, alpha=0.7)
    ax_mag.semilogx(w, b_pid["mag"], color=COLOR_PID, linestyle="--", linewidth=LW, label="PID çevrim kazancı")
    ax_mag.semilogx(w, b_lqr["mag"], color=COLOR_LQR, linestyle="-", linewidth=LW, label="LQR çevrim kazancı")
    ax_mag.set_ylabel("Genlik (dB)")
    ax_mag.legend(loc="upper right", frameon=False)

    ax_ph.semilogx(w, b_pid["phase"], color=COLOR_PID, linestyle="--", linewidth=LW)
    ax_ph.semilogx(w, b_lqr["phase"], color=COLOR_LQR, linestyle="-", linewidth=LW)
    ax_ph.axhline(-180, color="#7d9193", linewidth=0.8, linestyle=":")
    ax_ph.set_ylabel("Faz (°)")
    ax_ph.set_xlabel("Açısal frekans ω (rad/s)")
    ax_ph.set_xlim(w[0], w[-1])

    save_fig(fig, "fig_bode.png")


def plot_three_panel_comparison(
    run_pid: dict[str, Any],
    run_lqr: dict[str, Any],
    filename: str,
    push_window: tuple[float, float] | None = None,
) -> None:
    t = np.asarray(run_lqr["t"], dtype=float)
    th_pid = np.degrees(np.asarray(run_pid["th"], dtype=float))
    th_lqr = np.degrees(np.asarray(run_lqr["th"], dtype=float))
    x_pid = np.asarray(run_pid["x"], dtype=float) * 100.0
    x_lqr = np.asarray(run_lqr["x"], dtype=float) * 100.0
    u_pid = np.asarray(run_pid["u"], dtype=float)
    u_lqr = np.asarray(run_lqr["u"], dtype=float)

    fig, axes = plt.subplots(
        3, 1, sharex=True, figsize=(FIG_W_IN, 12.6 / 2.54), dpi=300, constrained_layout=True
    )
    for idx, ax in enumerate(axes):
        style_axis(ax)
        ax.axhline(0.0, color=COLOR_INK, linewidth=0.6, alpha=0.35)
        if push_window is not None:
            span_label = (
                f"Bozucu darbe ({push_window[0]:.1f}–{push_window[1]:.1f} s)"
                if idx == 0
                else None
            )
            ax.axvspan(
                push_window[0],
                push_window[1],
                color=COLOR_SINGLE,
                alpha=0.14,
                zorder=0,
                label=span_label,
            )
            ax.axvline(push_window[0], color=COLOR_SINGLE, linewidth=0.9, linestyle=":", alpha=0.75)

    axes[0].plot(t, th_pid, color=COLOR_PID, linestyle="--", linewidth=LW, label="PID")
    axes[0].plot(t, th_lqr, color=COLOR_LQR, linestyle="-", linewidth=LW, label="LQR")
    axes[0].set_ylabel("Sarkaç açısı θ (°)")
    axes[0].legend(
        loc="lower center",
        bbox_to_anchor=(0.5, 1.02),
        ncol=3 if push_window is not None else 2,
        frameon=False,
    )

    axes[1].plot(t, x_pid, color=COLOR_PID, linestyle="--", linewidth=LW)
    axes[1].plot(t, x_lqr, color=COLOR_LQR, linestyle="-", linewidth=LW)
    axes[1].set_ylabel("Araba konumu x (cm)")

    axes[2].plot(t, u_pid, color=COLOR_PID, linestyle="--", linewidth=LW)
    axes[2].plot(t, u_lqr, color=COLOR_LQR, linestyle="-", linewidth=LW)
    axes[2].set_ylabel("Denetim kuvveti F (N)")
    axes[2].set_xlabel("Zaman (s)")
    axes[2].set_xlim(t[0], t[-1])

    save_fig(fig, filename)


def plot_kaldirma(ts: dict[str, Any]) -> None:
    run = ts["runs"]["swing"]
    t = np.asarray(run["t"], dtype=float)
    th_deg = np.degrees(np.unwrap(np.asarray(run["th"], dtype=float)))
    x_cm = np.asarray(run["x"], dtype=float) * 100.0
    u = np.asarray(run["u"], dtype=float)

    settled_eq = round(float(th_deg[-1]) / 360.0) * 360.0

    fig, axes = plt.subplots(
        3, 1, sharex=True, figsize=(FIG_W_IN, 12.6 / 2.54), dpi=300, constrained_layout=True
    )
    for ax in axes:
        style_axis(ax)

    axes[0].axhline(settled_eq, color=COLOR_INK, linestyle=":", linewidth=0.9, alpha=0.6)
    axes[0].plot(t, th_deg, color=COLOR_SINGLE, linewidth=LW)
    axes[0].set_ylabel("Sarkaç açısı θ (°)")

    axes[1].axhline(0.0, color=COLOR_INK, linewidth=0.6, alpha=0.35)
    axes[1].plot(t, x_cm, color=COLOR_SINGLE, linewidth=LW)
    axes[1].set_ylabel("Araba konumu x (cm)")

    axes[2].axhline(0.0, color=COLOR_INK, linewidth=0.6, alpha=0.35)
    axes[2].plot(t, u, color=COLOR_SINGLE, linewidth=LW)
    axes[2].set_ylabel("Denetim kuvveti F (N)")
    axes[2].set_xlabel("Zaman (s)")
    axes[2].set_xlim(t[0], t[-1])

    save_fig(fig, "fig_kaldirma.png")


def plot_gurultu(ts: dict[str, Any]) -> None:
    run = ts["runs"]["lqr_noise"]
    t = np.asarray(run["t"], dtype=float)
    th_true = np.degrees(np.asarray(run["th"], dtype=float))
    th_meas = np.degrees(np.asarray(run["thMeas"], dtype=float))

    mask = (t >= 8.0 - 1e-9) & (t <= 12.0 + 1e-9)
    t_seg = t[mask]
    true_seg = th_true[mask]
    meas_seg = th_meas[mask]

    dt = float(np.median(np.diff(t_seg)))
    fs = 1.0 / dt
    n_seg = len(t_seg)
    win = np.hanning(n_seg)
    win_scale = 2.0 / np.sum(win)

    freqs = np.fft.rfftfreq(n_seg, d=dt)
    spec_meas = np.abs(np.fft.rfft((meas_seg - np.mean(meas_seg)) * win)) * win_scale
    spec_true = np.abs(np.fft.rfft((true_seg - np.mean(true_seg)) * win)) * win_scale

    pos = freqs > 0.0
    f_pos = freqs[pos]
    s_meas = np.maximum(spec_meas[pos], 1e-12)
    s_true = np.maximum(spec_true[pos], 1e-12)

    fig, (ax_t, ax_f) = plt.subplots(
        2, 1, figsize=(FIG_W_IN, 10.6 / 2.54), dpi=300, constrained_layout=True
    )
    style_axis(ax_t)
    style_axis(ax_f)

    ax_t.plot(t_seg, meas_seg, color=COLOR_PID, linestyle="--", linewidth=LW, alpha=0.75, label="Ölçülen açı (ham)")
    ax_t.plot(t_seg, true_seg, color=COLOR_LQR, linestyle="-", linewidth=LW, label="Gerçek açı θ")
    ax_t.set_xlabel("Zaman (s)")
    ax_t.set_ylabel("Sarkaç açısı (°)")
    ax_t.set_xlim(8.0, 12.0)
    ax_t.legend(loc="lower center", bbox_to_anchor=(0.5, 1.02), ncol=2, frameon=False)

    fc = float(ts["config"]["sensor"]["fc"])
    ax_f.axvline(fc, color=COLOR_INK, linestyle=":", linewidth=0.9, alpha=0.65, label=f"Filtre kesimi ({fc:.0f} Hz)")
    ax_f.semilogy(f_pos, s_meas, color=COLOR_PID, linestyle="--", linewidth=LW, alpha=0.85, label="Ölçülen açı (ham)")
    ax_f.semilogy(f_pos, s_true, color=COLOR_LQR, linestyle="-", linewidth=LW, label="Gerçek açı θ")
    ax_f.set_xlabel("Frekans (Hz)")
    ax_f.set_ylabel("Genlik spektrumu (°)")
    ax_f.set_xlim(0.0, fs / 2.0)
    ax_f.legend(loc="lower center", bbox_to_anchor=(0.5, 1.02), ncol=3, frameon=False)

    save_fig(fig, "fig_gurultu.png")


def plot_dogrulama(
    t_pid: np.ndarray,
    err_pid_deg: np.ndarray,
    t_lqr: np.ndarray,
    err_lqr_deg: np.ndarray,
) -> None:
    floor = 1e-15
    fig, ax = plt.subplots(figsize=(FIG_W_IN, 7.0 / 2.54), dpi=300, constrained_layout=True)
    style_axis(ax)

    ax.semilogy(
        t_pid[1:],
        np.maximum(err_pid_deg[1:], floor),
        color=COLOR_PID,
        linestyle="--",
        linewidth=LW,
        label="PID",
    )
    ax.semilogy(
        t_lqr[1:],
        np.maximum(err_lqr_deg[1:], floor),
        color=COLOR_LQR,
        linestyle="-",
        linewidth=LW,
        label="LQR",
    )
    ax.set_xlabel("Zaman (s)")
    ax.set_ylabel("Mutlak açı hatası |Δθ| (°)")
    ax.set_xlim(0.0, max(float(t_pid[-1]), float(t_lqr[-1])))
    ax.legend(loc="lower center", bbox_to_anchor=(0.5, 1.02), ncol=2, frameon=False)

    save_fig(fig, "fig_dogrulama.png")


# ---------------------------------------------------------------------------
# Ana doğrulama akışı
# ---------------------------------------------------------------------------


def main() -> int:
    t0 = time.perf_counter()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    configure_matplotlib()

    with TS_RESULTS_PATH.open("r", encoding="utf-8") as f:
        ts = json.load(f)

    p = ts["params"]
    cfg = ts["config"]

    # 1. Doğrusallaştırma ve CARE ile LQR kazancı K
    A, B = linearize_plant(p)
    K_scipy = compute_lqr_gain(A, B, cfg["lqr"])
    K_ts = np.asarray(ts["analysis"]["lqr"]["K"], dtype=float)
    k_max_diff = float(np.max(np.abs(K_scipy - K_ts)))
    k_pass = k_max_diff < TOL_K

    # 2. Açık ve kapalı çevrim kutupları (eigvals)
    open_poles_py = np.linalg.eigvals(A)
    open_pole_diff = match_poles_max_diff(open_poles_py, ts["analysis"]["lqr"]["openPoles"])

    closed_poles_py: dict[str, np.ndarray] = {}
    pole_diffs: dict[str, float] = {"open": open_pole_diff}
    pole_pass: dict[str, bool] = {"open": open_pole_diff < TOL_POLE}

    for mode in ("none", "pid", "lqr"):
        A_m, B_m, K_m = build_loop_matrices(A, B, mode, cfg, K_scipy)
        A_cl = A_m - B_m @ K_m.reshape(1, -1)
        eig_cl = np.linalg.eigvals(A_cl)
        closed_poles_py[mode] = eig_cl
        diff = match_poles_max_diff(eig_cl, ts["analysis"][mode]["closedPoles"])
        pole_diffs[mode] = diff
        pole_pass[mode] = diff < TOL_POLE

    # 3. Bode karşılaştırması (sistem theta/F + PID ve LQR çevrimleri)
    bode_results: dict[str, dict[str, Any]] = {}
    mag_err, ph_err = compare_bode(
        A, B, np.array([0.0, 0.0, 1.0, 0.0]), ts["analysis"]["plantBode"]
    )
    bode_results["plant_theta_F"] = {
        "max_mag_err_db": mag_err,
        "max_phase_err_deg": ph_err,
        "pass": (mag_err < TOL_BODE_MAG_DB) and (ph_err < TOL_BODE_PHASE_DEG),
    }

    for mode in ("pid", "lqr"):
        A_m, B_m, K_m = build_loop_matrices(A, B, mode, cfg, K_scipy)
        mag_err, ph_err = compare_bode(A_m, B_m, K_m, ts["analysis"][mode]["loopBode"])
        bode_results[f"loop_{mode}"] = {
            "max_mag_err_db": mag_err,
            "max_phase_err_deg": ph_err,
            "pass": (mag_err < TOL_BODE_MAG_DB) and (ph_err < TOL_BODE_PHASE_DEG),
        }

    # 4. Doğrusal olmayan yörünge karşılaştırması (DOP853, 5 ms ZOH)
    s10 = [0.0, 0.0, math.radians(10.0), 0.0]
    s0_zero = [0.0, 0.0, 0.0, 0.0]
    push_spec = (1.0, 2.0, 0.1)

    traj_specs: list[tuple[str, str, list[float], tuple[float, float, float] | None]] = [
        ("none", "none", s10, None),
        ("pid", "pid", s10, None),
        ("lqr", "lqr", s10, None),
        ("lqr_push", "lqr", s0_zero, push_spec),
        ("pid_push", "pid", s0_zero, push_spec),
    ]

    traj_results: dict[str, dict[str, Any]] = {}
    err_series: dict[str, tuple[np.ndarray, np.ndarray]] = {}

    for key, mode, s0, push in traj_specs:
        ts_run = ts["runs"][key]
        t_ts = np.asarray(ts_run["t"], dtype=float)
        th_ts = np.asarray(ts_run["th"], dtype=float)
        x_ts = np.asarray(ts_run["x"], dtype=float)
        n_steps = len(t_ts) - 1

        py_run = simulate_nonlinear(p, cfg, mode, K_scipy, s0, n_steps, push=push)

        th_err_deg = np.abs(np.degrees(wrap_array(py_run["th"] - th_ts)))
        x_err_mm = np.abs(py_run["x"] - x_ts) * 1000.0

        max_th = float(np.max(th_err_deg))
        max_x = float(np.max(x_err_mm))
        ok = (max_th < TOL_TRAJ_TH_DEG) and (max_x < TOL_TRAJ_X_MM)

        traj_results[key] = {
            "max_theta_err_deg": max_th,
            "max_x_err_mm": max_x,
            "pass": ok,
        }
        if key in ("pid", "lqr"):
            err_series[key] = (t_ts, th_err_deg)

    # 5. Rapor grafiklerini üret
    plot_acik_cevrim(ts)
    plot_kutup_sifir(open_poles_py, closed_poles_py["pid"], closed_poles_py["lqr"])
    plot_bode(ts)
    plot_three_panel_comparison(ts["runs"]["pid"], ts["runs"]["lqr"], "fig_karsilastirma.png")
    plot_three_panel_comparison(
        ts["runs"]["pid_push"],
        ts["runs"]["lqr_push"],
        "fig_bozucu.png",
        push_window=(1.0, 1.1),
    )
    plot_kaldirma(ts)
    plot_gurultu(ts)
    plot_dogrulama(
        err_series["pid"][0],
        err_series["pid"][1],
        err_series["lqr"][0],
        err_series["lqr"][1],
    )

    # 6. Sonuç tablosu ve JSON çıktısı
    rows: list[tuple[str, str, str, str, bool]] = [
        ("LQR Kazancı (CARE)", "max |ΔK|", f"{k_max_diff:.3e}", f"< {TOL_K:.0e}", k_pass),
        ("Açık Çevrim Kutupları", "max |Δs|", f"{pole_diffs['open']:.3e}", f"< {TOL_POLE:.0e}", pole_pass["open"]),
        ("Kapalı Kutuplar (none)", "max |Δs|", f"{pole_diffs['none']:.3e}", f"< {TOL_POLE:.0e}", pole_pass["none"]),
        ("Kapalı Kutuplar (pid)", "max |Δs|", f"{pole_diffs['pid']:.3e}", f"< {TOL_POLE:.0e}", pole_pass["pid"]),
        ("Kapalı Kutuplar (lqr)", "max |Δs|", f"{pole_diffs['lqr']:.3e}", f"< {TOL_POLE:.0e}", pole_pass["lqr"]),
    ]

    bode_labels = {
        "plant_theta_F": "Bode Sistem (θ/F)",
        "loop_pid": "Bode Çevrim (PID)",
        "loop_lqr": "Bode Çevrim (LQR)",
    }
    for bkey, label in bode_labels.items():
        br = bode_results[bkey]
        rows.append(
            (
                label,
                "max |ΔG|, |Δφ|",
                f"{br['max_mag_err_db']:.2e} dB, {br['max_phase_err_deg']:.2e}°",
                f"<{TOL_BODE_MAG_DB:g} dB, <{TOL_BODE_PHASE_DEG:g}°",
                bool(br["pass"]),
            )
        )

    traj_labels = {
        "none": "Yörünge (none)",
        "pid": "Yörünge (pid)",
        "lqr": "Yörünge (lqr)",
        "lqr_push": "Yörünge (lqr_push)",
        "pid_push": "Yörünge (pid_push)",
    }
    for tkey, label in traj_labels.items():
        tr = traj_results[tkey]
        rows.append(
            (
                label,
                "max |Δθ|, |Δx|",
                f"{tr['max_theta_err_deg']:.3e}°, {tr['max_x_err_mm']:.3e} mm",
                f"<{TOL_TRAJ_TH_DEG:g}°, <{TOL_TRAJ_X_MM:g} mm",
                bool(tr["pass"]),
            )
        )

    all_passed = all(r[4] for r in rows)
    elapsed_s = time.perf_counter() - t0

    summary = {
        "passed": all_passed,
        "elapsed_seconds": round(elapsed_s, 3),
        "lqr_K": {
            "scipy": [float(v) for v in K_scipy],
            "ts": [float(v) for v in K_ts],
            "max_abs_diff": k_max_diff,
            "pass": k_pass,
        },
        "poles": {
            k: {"max_abs_diff": float(v), "pass": bool(pole_pass[k])}
            for k, v in pole_diffs.items()
        },
        "bode": bode_results,
        "trajectories": traj_results,
        "figures": [
            "fig_acik_cevrim.png",
            "fig_kutup_sifir.png",
            "fig_bode.png",
            "fig_karsilastirma.png",
            "fig_bozucu.png",
            "fig_kaldirma.png",
            "fig_gurultu.png",
            "fig_dogrulama.png",
        ],
    }

    OUT_RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUT_RESULTS_PATH.open("w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2, ensure_ascii=False)

    # Türkçe doğrulama tablosunu yazdır
    header = ("Kontrol", "Ölçüt", "Ölçülen Fark", "Eşik", "Durum")
    w0 = max(len(header[0]), *(len(r[0]) for r in rows))
    w1 = max(len(header[1]), *(len(r[1]) for r in rows))
    w2 = max(len(header[2]), *(len(r[2]) for r in rows))
    w3 = max(len(header[3]), *(len(r[3]) for r in rows))
    w4 = max(len(header[4]), 4)

    sep = f"+-{'-' * w0}-+-{'-' * w1}-+-{'-' * w2}-+-{'-' * w3}-+-{'-' * w4}-+"
    print("\nBAĞIMSIZ SCIPY DOĞRULAMA SONUÇLARI")
    print(sep)
    print(
        f"| {header[0]:<{w0}} | {header[1]:<{w1}} | {header[2]:<{w2}} | "
        f"{header[3]:<{w3}} | {header[4]:<{w4}} |"
    )
    print(sep)
    for name, metric, val, tol, ok in rows:
        status = "PASS" if ok else "FAIL"
        print(f"| {name:<{w0}} | {metric:<{w1}} | {val:<{w2}} | {tol:<{w3}} | {status:<{w4}} |")
    print(sep)
    print(
        f"Genel sonuç: {'PASS' if all_passed else 'FAIL'} | "
        f"Süre: {elapsed_s:.2f} s | Çıktı: verification/results.json"
    )

    return 0 if all_passed else 1


if __name__ == "__main__":
    sys.exit(main())
