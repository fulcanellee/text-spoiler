import React, { useState } from "react";
import { ColorPicker, Slider } from "antd";
import styles from "./demo.module.css";
import { TextSpoiler } from "./text-spoiler";
import {
    DEFAULT_PARTICLE_COLOR,
    DEFAULT_PARTICLE_SPEED,
    MAX_SPEED_MULTIPLIER,
    MIN_SPEED_MULTIPLIER,
} from "./text-spoiler/core/constants";

function Demo() {
    const [revealed, setRevealed] = useState(false);
    const [color, setColor] = useState(DEFAULT_PARTICLE_COLOR);
    const [driftSpeed, setDriftSpeed] = useState(DEFAULT_PARTICLE_SPEED);
    const [assemblySpeed, setAssemblySpeed] = useState(DEFAULT_PARTICLE_SPEED);

    return (
        <div className={styles.root}>
            <header className={styles.header}>
                <div
                    className={styles.spoiler}
                    onClick={() => setRevealed((v) => !v)}
                >
                    <TextSpoiler
                        in={revealed}
                        color={color}
                        speed={{ drift: driftSpeed, assembly: assemblySpeed }}
                    >
                        The secret is hidden in the dots
                    </TextSpoiler>
                </div>
                <div className={styles.controls}>
                    <div className={styles.control}>
                        <span className={styles.controlsLabel}>Color</span>
                        <ColorPicker
                            value={color}
                            onChange={(value) => setColor(value.toHexString())}
                        />
                    </div>
                    <div className={styles.control}>
                        <span className={styles.controlsLabel}>Drift speed</span>
                        <Slider
                            className={styles.speedSlider}
                            min={MIN_SPEED_MULTIPLIER}
                            max={MAX_SPEED_MULTIPLIER}
                            step={0.1}
                            value={driftSpeed}
                            onChange={setDriftSpeed}
                            aria-label="Drift speed"
                        />
                        <span className={styles.speedValue}>
                            {driftSpeed.toFixed(1)}×
                        </span>
                    </div>
                    <div className={styles.control}>
                        <span className={styles.controlsLabel}>
                            Assembly speed
                        </span>
                        <Slider
                            className={styles.speedSlider}
                            min={MIN_SPEED_MULTIPLIER}
                            max={MAX_SPEED_MULTIPLIER}
                            step={0.1}
                            value={assemblySpeed}
                            onChange={setAssemblySpeed}
                            aria-label="Assembly speed"
                        />
                        <span className={styles.speedValue}>
                            {assemblySpeed.toFixed(1)}×
                        </span>
                    </div>
                </div>
            </header>
        </div>
    );
}

export default Demo;
