
export interface AgentState {
  x: number;
  y: number;
  angle: number;
}

export interface Food {
  x: number;
  y: number;
}

export type MotorOutputs = [number, number, number]; // [left, right, forward]

export interface SimulationFrame {
  agent: AgentState;
  food: Food;
  ringActivity: number[];
  motorOutputs: MotorOutputs;
  episode: number;
  step: number;
  totalSteps: number;
  totalEpisodes: number;
}

export interface LearningDataPoint {
  episode: number;
  reward: number;
}

export interface SimulationParams {
    episodes: number;
    stepsPerEpisode: number;
    ringNeurons: number;
    seed: number;
    renderEvery: number;
}
