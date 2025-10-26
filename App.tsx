import React, { useState, useRef, useEffect, useMemo } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine } from 'recharts';
import type { SimulationFrame, LearningDataPoint, SimulationParams, AgentState, Food, MotorOutputs } from './types';
import { useSimulation } from './services/simulationService';

// --- UI Components (defined outside main App component to prevent re-creation) ---

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  disabled: boolean;
  name: string;
}

const Slider: React.FC<SliderProps> = ({ label, value, min, max, step, onChange, disabled, name }) => (
    <div>
        <label className="block text-sm font-medium text-gray-300">{label}: <span className="font-bold text-cyan-400">{value}</span></label>
        <input
            type="range"
            name={name}
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={onChange}
            disabled={disabled}
            className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer disabled:cursor-not-allowed"
        />
    </div>
);

interface ArenaCanvasProps {
  agent: AgentState | null;
  food: Food | null;
}

const ArenaCanvas: React.FC<ArenaCanvasProps> = ({ agent: targetAgent, food }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const renderedState = useRef<{ agent: AgentState; trail: { x: number; y: number }[] }>({
        agent: { x: 300, y: 200, angle: 0 },
        trail: [],
    }).current;
    
    const arenaWidth = 600;
    const arenaHeight = 400;

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        
        let animationFrameId: number;

        const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
        const angleLerp = (a1: number, a2: number, t: number) => {
            const da = (a2 - a1) % (2 * Math.PI);
            return a1 + (2 * da % (2 * Math.PI) - da) * t;
        };

        const render = () => {
            if (targetAgent) {
                renderedState.agent.x = lerp(renderedState.agent.x, targetAgent.x, 0.15);
                renderedState.agent.y = lerp(renderedState.agent.y, targetAgent.y, 0.15);
                renderedState.agent.angle = angleLerp(renderedState.agent.angle, targetAgent.angle, 0.15);
                
                renderedState.trail.push({ x: renderedState.agent.x, y: renderedState.agent.y });
                if (renderedState.trail.length > 30) {
                    renderedState.trail.shift();
                }
            } else {
                 if (renderedState.trail.length > 0) {
                    renderedState.trail.shift();
                }
            }
            
            ctx.clearRect(0, 0, arenaWidth, arenaHeight);
            
            ctx.fillStyle = 'rgb(22, 28, 38)';
            ctx.fillRect(0, 0, arenaWidth, arenaHeight);

            ctx.strokeStyle = 'rgba(60, 80, 120, 0.3)';
            ctx.lineWidth = 1;
            for(let x = 0; x < arenaWidth; x += 40) {
                ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, arenaHeight); ctx.stroke();
            }
            for(let y = 0; y < arenaHeight; y += 40) {
                ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(arenaWidth, y); ctx.stroke();
            }
            
            renderedState.trail.forEach((p, i) => {
                const opacity = i / renderedState.trail.length;
                ctx.fillStyle = `rgba(100, 180, 220, ${opacity * 0.5})`;
                ctx.beginPath();
                ctx.arc(p.x, p.y, (i / renderedState.trail.length) * 2.5, 0, 2 * Math.PI);
                ctx.fill();
            });

            if (food) {
                ctx.fillStyle = '#FFD700';
                ctx.strokeStyle = '#DAA520';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(food.x, food.y);
                ctx.arc(food.x, food.y, 10, 0.5, Math.PI * 1.8);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }
            
            const { x, y, angle } = renderedState.agent;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(angle);
            
            ctx.strokeStyle = '#C0C0C0';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(-8, 0);
            ctx.quadraticCurveTo(-15, -8, -20, 0);
            ctx.stroke();

            ctx.fillStyle = '#D3D3D3';
            ctx.strokeStyle = '#A9A9A9';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.ellipse(0, 0, 12, 8, 0, 0, 2 * Math.PI);
            ctx.fill();
            ctx.stroke();
            
            ctx.fillStyle = '#E6E6FA';
            ctx.beginPath();
            ctx.arc(6, -7, 5, 0, 2 * Math.PI);
            ctx.arc(6, 7, 5, 0, 2 * Math.PI);
            ctx.fill();
            ctx.stroke();
            
            ctx.fillStyle = 'black';
            ctx.beginPath();
            ctx.arc(8, 0, 1.5, 0, 2 * Math.PI);
            ctx.fill();
            ctx.restore();
            
            ctx.strokeStyle = 'rgb(60, 80, 120)';
            ctx.lineWidth = 2;
            ctx.strokeRect(0, 0, arenaWidth, arenaHeight);
            
            animationFrameId = requestAnimationFrame(render);
        };
        
        render();

        return () => {
            cancelAnimationFrame(animationFrameId);
        };

    }, [targetAgent, food, renderedState]);

    return <canvas ref={canvasRef} width={arenaWidth} height={arenaHeight} className="rounded-lg shadow-lg w-full h-auto" />;
};


interface NetworkVizProps {
    ringActivity: number[];
    motorOutputs: MotorOutputs;
}

const NetworkViz: React.FC<NetworkVizProps> = ({ ringActivity, motorOutputs }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const width = 280;
    const height = 400;

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.fillStyle = 'rgb(20, 22, 28)';
        ctx.fillRect(0, 0, width, height);

        // Ring activity
        const centerX = width / 2;
        const centerY = 120;
        const radius = 70;
        const N = ringActivity.length;
        ringActivity.forEach((a, i) => {
            const theta = 2 * Math.PI * i / N;
            const r = radius + a * 20;
            const x = centerX + Math.cos(theta) * r;
            const y = centerY + Math.sin(theta) * r;
            const brightness = Math.floor(80 + Math.min(175, a * 255));
            ctx.fillStyle = `rgb(0, ${brightness}, ${brightness})`;
            ctx.beginPath();
            ctx.arc(x, y, 4, 0, 2*Math.PI);
            ctx.fill();
        });

        // Motor bars
        const barX = 20;
        const barY = centerY + 125;
        const barW = width - 40;
        const barHeight = 15;
        const barSpacing = 30; // Increased spacing for labels
        const [left, right, forward] = motorOutputs;
        const lw = ((left + 1) / 2) * barW;
        const rw = ((right + 1) / 2) * barW;
        const fw = forward * barW;
        
        ctx.font = '12px sans-serif';
        ctx.fillStyle = 'rgb(180, 200, 230)';
        ctx.fillText("Motor Outputs", barX, barY - 20);
        
        // Left bar
        ctx.fillStyle = 'rgb(255, 120, 140)';
        ctx.fillText("Left", barX, barY - 5);
        ctx.strokeStyle = 'rgb(70, 70, 90)';
        ctx.strokeRect(barX, barY, barW, barHeight);
        ctx.fillRect(barX, barY, lw, barHeight);

        // Right bar
        const rightY = barY + barSpacing;
        ctx.fillStyle = 'rgb(80, 200, 150)';
        ctx.fillText("Right", barX, rightY - 5);
        ctx.strokeStyle = 'rgb(70, 70, 90)';
        ctx.strokeRect(barX, rightY, barW, barHeight);
        ctx.fillRect(barX, rightY, rw, barHeight);
        
        // Forward bar
        const forwardY = barY + 2 * barSpacing;
        ctx.fillStyle = 'rgb(90, 150, 255)';
        ctx.fillText("Forward", barX, forwardY - 5);
        ctx.strokeStyle = 'rgb(70, 70, 90)';
        ctx.strokeRect(barX, forwardY, barW, barHeight);
        ctx.fillRect(barX, forwardY, fw, barHeight);

    }, [ringActivity, motorOutputs]);

    return <canvas ref={canvasRef} width={width} height={height} className="rounded-lg shadow-lg w-full h-auto" />;
};


// --- Main Application Component ---

export default function App() {
    const [params, setParams] = useState<SimulationParams>({
        episodes: 8,
        stepsPerEpisode: 200,
        ringNeurons: 64,
        seed: 0,
        renderEvery: 2,
    });
    const { frame, learningHistory, isRunning, runSimulation, stopSimulation } = useSimulation();

    const handleParamChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setParams({ ...params, [e.target.name]: Number(e.target.value) });
    };

    const handleRunClick = () => {
        if (isRunning) {
            stopSimulation();
        } else {
            runSimulation(params);
        }
    };
    
    const { chartData, stats } = useMemo(() => {
        const MOVING_AVG_WINDOW = 3;
        const data = learningHistory.map((d, i, arr) => {
            const window = arr.slice(Math.max(0, i - MOVING_AVG_WINDOW + 1), i + 1);
            const movingAverage = window.reduce((sum, item) => sum + item.reward, 0) / window.length;
            return { ...d, 'Moving Average': movingAverage };
        });

        if (learningHistory.length === 0) {
            return { chartData: [], stats: { max: 0, avg: 0 } };
        }
        const rewards = learningHistory.map(d => d.reward);
        const max = Math.max(...rewards);
        const avg = rewards.reduce((sum, r) => sum + r, 0) / rewards.length;
        return { chartData: data, stats: { max, avg } };
    }, [learningHistory]);

    return (
        <div className="min-h-screen bg-gray-900 text-gray-200 p-4 sm:p-6 lg:p-8">
            <div className="max-w-7xl mx-auto">
                <header className="text-center mb-8">
                    <h1 className="text-3xl sm:text-4xl font-bold text-cyan-400">CAN Navigation</h1>
                    <p className="mt-2 text-lg text-gray-400">A biologically-inspired navigation demo</p>
                </header>
                
                <div className="bg-gray-800 p-6 rounded-xl shadow-2xl border border-gray-700 mb-8">
                    <h2 className="text-xl font-semibold mb-3 text-cyan-300">How It Works</h2>
                    <div className="space-y-3 text-gray-300">
                        <p>
                            This simulation demonstrates how a simple agent learns to navigate its environment using a neural network inspired by the brain's spatial processing systems.
                        </p>
                        <p>
                            <strong>The Agent's Brain:</strong> A <strong className="text-white">Ring Network</strong> (visualized on the right) acts as an internal compass. The 'bump' of activity represents the agent's belief about the direction of the food. The network constantly tries to update this representation to point towards the goal.
                        </p>
                        <p>
                            <strong>Learning to Move:</strong> The agent's <strong className="text-white">Motor Outputs</strong> (left/right turn, forward speed) are initially random. When the agent gets close to the food, it receives a <strong className="text-white">reward</strong>. This reward strengthens the neural connections that led to the successful action, a process called Hebbian learning.
                        </p>
                        <p>
                           <strong>The Goal:</strong> Over multiple <strong className="text-white">episodes</strong>, the agent gets better at navigating directly to the food, which is reflected by the increasing total reward shown on the <strong className="text-white">Learning Progress</strong> chart.
                        </p>
                    </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                    {/* Controls Column */}
                    <div className="lg:col-span-1 bg-gray-800 p-6 rounded-xl shadow-2xl border border-gray-700">
                        <h2 className="text-2xl font-semibold mb-6 border-b border-gray-600 pb-3">Simulation Controls</h2>
                        <div className="space-y-6">
                           <Slider label="Episodes" name="episodes" min={1} max={40} step={1} value={params.episodes} onChange={handleParamChange} disabled={isRunning} />
                           <Slider label="Steps per episode" name="stepsPerEpisode" min={20} max={1200} step={10} value={params.stepsPerEpisode} onChange={handleParamChange} disabled={isRunning} />
                           <Slider label="Ring neurons (resolution)" name="ringNeurons" min={16} max={256} step={1} value={params.ringNeurons} onChange={handleParamChange} disabled={isRunning} />
                           <Slider label="Render every N steps" name="renderEvery" min={1} max={8} step={1} value={params.renderEvery} onChange={handleParamChange} disabled={isRunning} />
                           <div>
                                <label className="block text-sm font-medium text-gray-300">Random seed</label>
                                <input type="number" name="seed" value={params.seed} onChange={handleParamChange} disabled={isRunning} className="mt-1 w-full bg-gray-700 border border-gray-600 rounded-md p-2 focus:ring-cyan-500 focus:border-cyan-500"/>
                           </div>
                           <button onClick={handleRunClick} className={`w-full py-3 px-4 font-bold rounded-lg text-white transition-all duration-300 ${isRunning ? 'bg-red-600 hover:bg-red-700' : 'bg-cyan-600 hover:bg-cyan-700'}`}>
                                {isRunning ? 'Stop Simulation' : 'Run Simulation'}
                           </button>
                        </div>
                    </div>
                    
                    {/* Visualizations Column */}
                    <div className="lg:col-span-2 space-y-8">
                         <div className="bg-gray-800 p-4 rounded-xl shadow-2xl border border-gray-700">
                             <h3 className="text-xl font-semibold mb-2 text-center text-gray-300">
                                {frame ? `Episode: ${frame.episode}/${frame.totalEpisodes} | Step: ${frame.step}/${frame.totalSteps}` : 'Simulation View'}
                             </h3>
                            <div className="flex flex-col md:flex-row gap-4 items-center justify-center">
                               <div className="flex-grow">
                                   <ArenaCanvas agent={frame?.agent ?? null} food={frame?.food ?? null} />
                               </div>
                               <div className="w-full md:w-auto">
                                   {frame ? (
                                      <NetworkViz ringActivity={frame.ringActivity} motorOutputs={frame.motorOutputs} />
                                   ) : (
                                       <div className="w-[280px] h-[400px] bg-gray-900/50 rounded-lg flex items-center justify-center">
                                           <p className="text-gray-400 text-center p-4">Network activity will be shown here.</p>
                                       </div>
                                   )}
                               </div>
                            </div>
                         </div>
                         <div className="bg-gray-800 p-6 rounded-xl shadow-2xl border border-gray-700 h-96 flex flex-col">
                            <h3 className="text-xl font-semibold mb-4 text-gray-300">Learning Progress</h3>
                            {learningHistory.length > 0 ? (
                            <>
                                <div className="grid grid-cols-2 gap-4 text-center mb-4">
                                    <div>
                                        <p className="text-sm text-gray-400">Max Reward</p>
                                        <p className="text-2xl font-bold text-green-400">{stats.max.toFixed(2)}</p>
                                    </div>
                                    <div>
                                        <p className="text-sm text-gray-400">Average Reward</p>
                                        <p className="text-2xl font-bold text-yellow-400">{stats.avg.toFixed(2)}</p>
                                    </div>
                                </div>
                                <div className="flex-grow">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <LineChart data={chartData} margin={{ top: 5, right: 20, left: -10, bottom: 20 }}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#4A5568" />
                                            <XAxis dataKey="episode" stroke="#9CA3AF" label={{ value: 'Episode', position: 'insideBottom', offset: -15, fill: '#9CA3AF' }} />
                                            <YAxis stroke="#9CA3AF" label={{ value: 'Total Reward', angle: -90, position: 'insideLeft', fill: '#9CA3AF' }}/>
                                            <Tooltip contentStyle={{ backgroundColor: 'rgba(31, 41, 55, 0.8)', border: '1px solid #4A5568' }} />
                                            <Legend wrapperStyle={{paddingTop: '20px'}} />
                                            <ReferenceLine y={stats.avg} label={{ value: 'Avg', fill: '#A0AEC0', fontSize: 12, position: 'insideTopLeft' }} stroke="#A0AEC0" strokeDasharray="3 3" />
                                            <Line type="monotone" dataKey="reward" stroke="#22D3EE" strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 8 }} name="Total Reward" />
                                            <Line type="monotone" dataKey="Moving Average" stroke="#FBBF24" strokeWidth={2} strokeDasharray="5 5" dot={false} />
                                        </LineChart>
                                    </ResponsiveContainer>
                                </div>
                            </>
                            ) : (
                                <div className="flex justify-center items-center h-full w-full">
                                    <p className="text-gray-400">Learning data will appear here.</p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}