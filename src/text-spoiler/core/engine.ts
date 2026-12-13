import type { FontSpec, Particle, Point, TextSpoilerSpeed } from "../types";
import {
    ALPHA_EPSILON,
    ASSEMBLE_SPEED,
    CROSSFADE_BASE_DURATION_MS,
    FRAME_DURATION_MS,
    LINE_HEIGHT_FALLBACK_RATIO,
    MAX_CROSSFADE_DURATION_MS,
    MAX_DEVICE_PIXEL_RATIO,
    MAX_SPEED_MULTIPLIER,
    MIN_CROSSFADE_DURATION_MS,
    MIN_SPEED_MULTIPLIER,
    RESIZE_DEBOUNCE_MS,
    RESIZE_TOLERANCE,
    REVEAL_SETTLED_RATIO,
    SAMPLING_GAP,
} from "./constants";
import {
    assignTargets,
    createParticles,
    driftParticle,
    scatterParticles,
    seekTarget,
} from "./particleSystem";
import { createSpoilerStateMachine } from "./stateMachine";
import type { SpoilerEffect } from "./stateMachine";
import {
    createRenderLoop,
    renderFrame,
    resolveColorChannels,
} from "./renderer";
import { sampleTextTargets } from "./textSampler";

const clampSpeed = (speed: number): number =>
    Math.min(MAX_SPEED_MULTIPLIER, Math.max(MIN_SPEED_MULTIPLIER, speed));

export const getCrossfadeDuration = (speed: number): number => {
    const duration = CROSSFADE_BASE_DURATION_MS / clampSpeed(speed);
    return Math.min(
        MAX_CROSSFADE_DURATION_MS,
        Math.max(MIN_CROSSFADE_DURATION_MS, duration),
    );
};

const getRevealDeadline = (particles: Particle[]): number => {
    const arrivalTimes = particles
        .map(
            (p) =>
                (Math.hypot(p.tx - p.x, p.ty - p.y) /
                    (ASSEMBLE_SPEED * p.pace)) *
                FRAME_DURATION_MS,
        )
        .sort((a, b) => a - b);

    return (
        arrivalTimes[Math.floor(particles.length * REVEAL_SETTLED_RATIO)] ??
        Infinity
    );
};

export interface SpoilerEngineOptions {
    text: string;
    color: string;
    speed: TextSpoilerSpeed;
    revealed: boolean;
    onReveal(): void;
    onConceal(): void;
    onRevealed?(): void;
    onHidden?(): void;
}

export interface SpoilerEngine {
    setRevealed(revealed: boolean): void;
    setSpeed(speed: TextSpoilerSpeed): void;
    destroy(): void;
}

export const createSpoilerEngine = (
    stage: HTMLDivElement,
    textEl: HTMLDivElement,
    canvas: HTMLCanvasElement,
    {
        text,
        color,
        speed,
        revealed,
        onReveal,
        onConceal,
        onRevealed,
        onHidden,
    }: SpoilerEngineOptions,
): SpoilerEngine => {
    let cancelled = false;
    let desiredRevealed = revealed;
    let driftSpeed = clampSpeed(speed.drift);
    let assemblySpeed = clampSpeed(speed.assembly);
    let crossfadeDuration = getCrossfadeDuration(speed.assembly);
    let inner: ((nextRevealed: boolean) => void) | null = null;
    const cleanups: Array<() => void> = [];
    const ink = resolveColorChannels(color);

    const boot = async (): Promise<void> => {
        if ("fonts" in document) {
            try {
                const cs = getComputedStyle(textEl);
                await document.fonts.load(
                    `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
                    text,
                );
                await document.fonts.ready;
            } catch {}
        }

        if (cancelled) {
            return;
        }

        const dpr = Math.min(
            window.devicePixelRatio || 1,
            MAX_DEVICE_PIXEL_RATIO,
        );

        let W = 0;
        let H = 0;
        let ctx: CanvasRenderingContext2D;
        let spec: FontSpec;
        let targets: Point[] = [];
        let particles: Particle[] = [];

        const machine = createSpoilerStateMachine();
        let assemblyElapsedMs = 0;
        let revealDeadlineMs = Infinity;

        const applyEffects = (effects: SpoilerEffect[]): boolean => {
            let stopLoop = false;
            for (const effect of effects) {
                switch (effect) {
                    case "assign-targets":
                        assignTargets(particles, targets);
                        assemblyElapsedMs = 0;
                        revealDeadlineMs = getRevealDeadline(particles);
                        break;
                    case "scatter":
                        scatterParticles(particles);
                        break;
                    case "start-loop":
                        loop.start();
                        break;
                    case "stop-loop":
                        stopLoop = true;
                        break;
                    case "reveal":
                        onReveal();
                        break;
                    case "conceal":
                        onConceal();
                        break;
                    case "notify-revealed":
                        onRevealed?.();
                        break;
                    case "notify-hidden":
                        onHidden?.();
                        break;
                }
            }
            return stopLoop;
        };

        const onFrame = (frameScale: number): boolean => {
            let settledCount = 0;
            const assembling = machine.getState() === "assembling";

            if (assembling && !machine.isRevealStarted()) {
                assemblyElapsedMs += frameScale * FRAME_DURATION_MS;
            }

            for (const p of particles) {
                if (assembling) {
                    if (
                        seekTarget(
                            p,
                            ASSEMBLE_SPEED * assemblySpeed,
                            machine.isRevealStarted(),
                            frameScale,
                            crossfadeDuration,
                        )
                    ) {
                        settledCount++;
                    }
                } else {
                    driftParticle(p, W, H, frameScale, driftSpeed);
                }
            }

            renderFrame(ctx, particles, W, H, ink);

            if (assembling) {
                if (
                    settledCount > particles.length * REVEAL_SETTLED_RATIO ||
                    assemblyElapsedMs >= revealDeadlineMs
                ) {
                    applyEffects(machine.send({ type: "reveal-threshold" }));
                }

                if (
                    machine.isRevealStarted() &&
                    particles.every((p) => p.a <= ALPHA_EPSILON)
                ) {
                    const stopLoop = applyEffects(
                        machine.send({ type: "particles-gone" }),
                    );
                    if (stopLoop) {
                        ctx.clearRect(0, 0, W, H);
                        return false;
                    }
                }
            }

            return true;
        };

        const loop = createRenderLoop(onFrame);
        cleanups.push(() => loop.stop());

        inner = (nextRevealed: boolean): void => {
            applyEffects(
                machine.send({ type: "set-revealed", revealed: nextRevealed }),
            );
        };

        let initialized = false;
        const setup = (): void => {
            const rect = stage.getBoundingClientRect();
            W = rect.width;
            H = Math.max(rect.height, 1);

            canvas.width = Math.round(W * dpr);
            canvas.height = Math.round(H * dpr);

            const context = canvas.getContext("2d");
            if (!context) {
                return;
            }
            context.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx = context;

            const cs = getComputedStyle(textEl);
            spec = {
                font: `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
                lineHeight:
                    parseFloat(cs.lineHeight) ||
                    parseFloat(cs.fontSize) * LINE_HEIGHT_FALLBACK_RATIO,
                letterSpacing: cs.letterSpacing || "0px",
            };

            const wasSettled = machine.getState() === "settled";
            targets = sampleTextTargets(text, spec, W, H, SAMPLING_GAP);
            particles = createParticles(targets.length, W, H);
            applyEffects(
                machine.send({
                    type: "reset",
                    settled: initialized ? wasSettled : desiredRevealed,
                }),
            );
            initialized = true;
        };

        setup();

        let resizeTimer = 0;
        const observer = new ResizeObserver(() => {
            window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(() => {
                if (cancelled) {
                    return;
                }
                const rect = stage.getBoundingClientRect();
                const w = rect.width;
                const h = Math.max(rect.height, 1);
                if (
                    Math.abs(w - W) > RESIZE_TOLERANCE ||
                    Math.abs(h - H) > RESIZE_TOLERANCE
                ) {
                    setup();
                }
            }, RESIZE_DEBOUNCE_MS);
        });
        observer.observe(stage);
        cleanups.push(() => {
            observer.disconnect();
            window.clearTimeout(resizeTimer);
        });
    };

    void boot();

    return {
        setRevealed(nextRevealed: boolean) {
            desiredRevealed = nextRevealed;
            inner?.(nextRevealed);
        },
        setSpeed(nextSpeed: TextSpoilerSpeed) {
            driftSpeed = clampSpeed(nextSpeed.drift);
            assemblySpeed = clampSpeed(nextSpeed.assembly);
            crossfadeDuration = getCrossfadeDuration(nextSpeed.assembly);
        },
        destroy() {
            cancelled = true;
            cleanups.forEach((fn) => fn());
        },
    };
};
