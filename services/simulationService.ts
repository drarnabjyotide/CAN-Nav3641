
import { useState, useRef, useCallback } from 'react';
import type { SimulationFrame, LearningDataPoint, SimulationParams, AgentState, MotorOutputs } from '../types';

// A simple seeded pseudo-random number generator for deterministic results.
class SeededRandom {
    private seed: number;
    constructor(seed: number) {
        this.seed = seed;
    }
    next() {
        this.seed = (this.seed * 9301 + 49297) % 233280;
        return this.seed / 233280;
    }
    randn() {
        let u1 = 0, u2 = 0;
        while (u1 === 0) u1 = this.next();
        while (u2 === 0) u2 = this.next();
        return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    }
    uniform(min: number, max: number) {
        return this.next() * (max - min) + min;
    }
}

// --- Simulation / Network Code ---

class RingNetwork {
    public activity: number[];
    private W: number[][];

    constructor(
        public N: number = 64,
        private sigma_exc: number = 2.0,
        private sigma_inh: number = 6.0,
        private exc_scale: number = 1.0,
        private inh_scale: number = 0.9,
        private dt: number = 0.1
    ) {
        this.activity = new Array(N).fill(0);
        this.W = this._build_weights(sigma_exc, sigma_inh, exc_scale, inh_scale);
    }

    private _build_weights(sigma_exc: number, sigma_inh: number, exc_scale: number, inh_scale: number): number[][] {
        const inds = Array.from({ length: this.N }, (_, i) => i);
        const W = Array.from({ length: this.N }, () => new Array(this.N).fill(0));
        let meanW = new Array(this.N).fill(0);

        for (let i = 0; i < this.N; i++) {
            for (let j = 0; j < this.N; j++) {
                const d = Math.min(Math.abs(i - j), this.N - Math.abs(i - j));
                const exc = exc_scale * Math.exp(-(d ** 2) / (2 * sigma_exc ** 2));
                const inh = inh_scale * Math.exp(-(d ** 2) / (2 * sigma_inh ** 2));
                W[i][j] = exc - inh;
                meanW[i] += W[i][j];
            }
        }
        
        meanW = meanW.map(v => v / this.N);

        for (let i = 0; i < this.N; i++) {
            for (let j = 0; j < this.N; j++) {
                W[i][j] -= meanW[i];
            }
        }
        return W;
    }
    
    step(rng: SeededRandom, external_input: number[] | null = null, velocity_shift: number = 0.0, noise_scale: number = 0.01): number[] {
        const tanhActivity = this.activity.map(Math.tanh);
        const recurrent = new Array(this.N).fill(0);
        for(let i=0; i<this.N; i++) {
            for(let j=0; j<this.N; j++) {
                recurrent[i] += this.W[i][j] * tanhActivity[j];
            }
        }

        if (Math.abs(velocity_shift) > 1e-8) {
            const shift = Math.round(velocity_shift);
            if (shift !== 0) {
                 const rolled = [...this.activity.slice(-shift), ...this.activity.slice(0, this.N - shift)];
                 this.activity = this.activity.map((val, i) => (1 - 0.3) * val + 0.3 * rolled[i]);
            }
        }

        let inp = recurrent;
        if (external_input) {
            inp = inp.map((val, i) => val + external_input[i]);
        }

        const noise = Array.from({length: this.N}, () => rng.randn() * noise_scale);
        this.activity = this.activity.map((val, i) => val + this.dt * (-val + Math.tanh(inp[i])) + noise[i]);
        this.activity = this.activity.map(val => Math.max(0.0, val));

        const s = this.activity.reduce((a, b) => a + b, 0);
        if (s > 1e-6) {
            const scale = (1.0 / s) * (this.N * 0.5);
            this.activity = this.activity.map(val => val * scale);
        }
        return this.activity;
    }
}

class MotorNetwork {
    private W: number[][];

    constructor(private ring_size: number, private lr: number = 1e-4, rng: SeededRandom) {
        this.W = Array.from({ length: 3 }, () => 
            Array.from({ length: ring_size }, () => 0.1 * rng.randn())
        );
    }

    predict(ring_activity: number[]): MotorOutputs {
        const out = new Array(3).fill(0);
        for(let i=0; i<3; i++) {
            for(let j=0; j<this.ring_size; j++) {
                out[i] += this.W[i][j] * ring_activity[j];
            }
        }
        const left = Math.tanh(out[0]);
        const right = Math.tanh(out[1]);
        const forward = Math.max(0.0, Math.tanh(out[2]));
        return [left, right, forward];
    }

    apply_reward_learning(ring_activity: number[], motor_output: MotorOutputs, reward: number): void {
        const mod = reward;
        if (Math.abs(mod) < 1e-9) return;

        for(let i=0; i<3; i++) {
            for(let j=0; j<this.ring_size; j++) {
                const delta = this.lr * mod * motor_output[i] * ring_activity[j];
                this.W[i][j] += delta;
            }
        }
    }
}

class MouseAgent implements AgentState {
    x: number = 0;
    y: number = 0;
    angle: number = 0;
    speed: number = 0.0;

    constructor(private arena_size: number = 600) {
        // FIX: this.reset() was called without arguments, but it requires one.
        // The agent is correctly reset within the simulation loop with a seeded random generator.
    }

    reset(rng: SeededRandom): void {
        this.x = this.arena_size * 0.5 + rng.uniform(-30, 30);
        this.y = this.arena_size * 0.5 + rng.uniform(-30, 30);
        this.angle = rng.uniform(0, 2 * Math.PI);
    }

    step(left: number, right: number, forward: number, dt: number = 1.0): void {
        const ang_vel = (right - left) * 0.12;
        this.angle += ang_vel * dt;
        const fwd = forward * 3.0;
        this.x += Math.cos(this.angle) * fwd * dt;
        this.y += Math.sin(this.angle) * fwd * dt;
        this.x = Math.max(1, Math.min(this.x, this.arena_size - 1));
        this.y = Math.max(1, Math.min(this.y, this.arena_size - 1));
    }

    pos(): { x: number; y: number } {
        return { x: this.x, y: this.y };
    }
}


// --- Custom Hook for Simulation ---

export const useSimulation = () => {
    const [frame, setFrame] = useState<SimulationFrame | null>(null);
    const [learningHistory, setLearningHistory] = useState<LearningDataPoint[]>([]);
    const [isRunning, setIsRunning] = useState(false);
    const animationFrameId = useRef<number>(0);
    const simulationState = useRef<any>(null);

    const runSimulation = useCallback(async (params: SimulationParams) => {
        if (isRunning) return;
        setIsRunning(true);
        setLearningHistory([]);
        setFrame(null);

        const rng = new SeededRandom(params.seed);
        const agent = new MouseAgent(600);
        agent.reset(rng); // Initial reset of the agent
        const ring = new RingNetwork(params.ringNeurons);
        const motor = new MotorNetwork(params.ringNeurons, 8e-5, rng);
        let food = { x: rng.uniform(80, 520), y: rng.uniform(80, 320) };
        
        const mid = Math.floor(params.ringNeurons / 2);
        for(let i = mid - 2; i <= mid + 2; i++) {
            if(i >= 0 && i < params.ringNeurons) ring.activity[i] = 1.0;
        }
        const sum = ring.activity.reduce((a,b) => a+b, 0);
        ring.activity = ring.activity.map(v => v * (params.ringNeurons * 0.5) / sum);

        simulationState.current = {
            ep: 0,
            step: 0,
            total_reward: 0.0,
            history: [],
            params, agent, ring, motor, food, rng
        };

        const loop = () => {
            const state = simulationState.current;
            if (!state) {
                setIsRunning(false);
                return;
            }

            // --- Main simulation step logic ---
            const { ep, step, params, agent, ring, motor, rng } = state;
            let { food, total_reward, history } = state;
            
            const dx = food.x - agent.x;
            const dy = food.y - agent.y;
            let dist = Math.hypot(dx, dy);
            const goal_angle = Math.atan2(dy, dx);
            let angle_diff = (goal_angle - agent.angle + Math.PI) % (2 * Math.PI) - Math.PI;

            const velocity_shift = -angle_diff * 0.2;

            const heading_idx = Math.floor(((agent.angle % (2 * Math.PI)) / (2 * Math.PI)) * params.ringNeurons);
            const ext = new Array(params.ringNeurons).fill(0);
            const offset = Math.round((angle_diff / (2*Math.PI)) * params.ringNeurons);
            const idx = (heading_idx + offset + params.ringNeurons) % params.ringNeurons;
            for (let i = 0; i < params.ringNeurons; i++) {
                const d = Math.min(Math.abs(i - idx), params.ringNeurons - Math.abs(i - idx));
                ext[i] = Math.exp(-(d ** 2) / (2 * 3.0 ** 2));
            }
            const ext_scale = 0.8 * Math.max(0.1, Math.exp(-dist / 250.0));
            ext.forEach((_, i) => ext[i] *= ext_scale);

            const a = ring.step(rng, ext, velocity_shift * 0.6, 0.02);
            const [left, right, forward] = motor.predict(a);
            agent.step(left, right, forward);

            let reward = 0.0;
            let reached = false;
            dist = Math.hypot(food.x - agent.x, food.y - agent.y);
            if (dist < 18) {
                reward = 1.0;
                reached = true;
            } else if (dist < 80) {
                reward = 0.02;
            }

            motor.apply_reward_learning(a, [left, right, forward], reward * 0.5);
            total_reward += reward;

            if (step % params.renderEvery === 0) {
                setFrame({
                    agent: { x: agent.x, y: agent.y, angle: agent.angle },
                    food,
                    ringActivity: [...a],
                    motorOutputs: [left, right, forward],
                    episode: ep + 1,
                    step: step + 1,
                    totalSteps: params.stepsPerEpisode,
                    totalEpisodes: params.episodes,
                });
            }
            
            state.step++;
            if (state.step >= params.stepsPerEpisode || reached) {
                history.push({ episode: ep + 1, reward: total_reward });
                setLearningHistory([...history]);
                state.ep++;
                state.step = 0;
                state.total_reward = 0.0;
                agent.reset(rng);
                state.food = { x: rng.uniform(80, 520), y: rng.uniform(80, 320) };
            }

            if (state.ep < params.episodes) {
                 animationFrameId.current = requestAnimationFrame(loop);
            } else {
                setIsRunning(false);
                simulationState.current = null;
            }
        };
        animationFrameId.current = requestAnimationFrame(loop);

    }, [isRunning]);

    const stopSimulation = useCallback(() => {
        cancelAnimationFrame(animationFrameId.current);
        simulationState.current = null;
        setIsRunning(false);
    }, []);

    return { frame, learningHistory, isRunning, runSimulation, stopSimulation };
};