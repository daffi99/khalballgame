import Phaser from 'phaser';
import { GameScene } from './scenes/GameScene';
import './style.css';

// Global error visualizer to capture and display any runtime exceptions on the screen
window.addEventListener('error', (event) => {
  const errorDiv = document.createElement('div');
  errorDiv.style.position = 'fixed';
  errorDiv.style.top = '10px';
  errorDiv.style.left = '10px';
  errorDiv.style.right = '10px';
  errorDiv.style.backgroundColor = 'rgba(239, 68, 68, 0.95)';
  errorDiv.style.color = '#ffffff';
  errorDiv.style.padding = '15px';
  errorDiv.style.fontFamily = 'monospace';
  errorDiv.style.fontSize = '12px';
  errorDiv.style.zIndex = '999999';
  errorDiv.style.borderRadius = '8px';
  errorDiv.style.boxShadow = '0 10px 15px -3px rgba(0, 0, 0, 0.3)';
  errorDiv.style.whiteSpace = 'pre-wrap';
  errorDiv.style.maxHeight = '90vh';
  errorDiv.style.overflowY = 'auto';
  
  errorDiv.innerHTML = `<strong>Runtime JavaScript Error Captured:</strong><br>${event.message}<br><br><strong>File:</strong> ${event.filename}:${event.lineno}:${event.colno}<br><br><strong>Stack Trace:</strong><br>${event.error?.stack || 'No stack trace available'}`;
  
  document.body.appendChild(errorDiv);
});

// Calculate canvas width dynamically based on the window's aspect ratio to ensure no black bars
const baseHeight = 720;
const windowRatio = window.innerWidth / window.innerHeight;
// Calculate the matching width. If window ratio is unusually wide, cap the width to avoid a landscape feel.
const dynamicWidth = Math.floor(baseHeight * Math.min(windowRatio, 0.8));

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  width: dynamicWidth,
  height: baseHeight,
  parent: 'app',
  backgroundColor: '#1e293b', // Fallback background color (Slate 800)
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  physics: {
    default: 'matter',
    matter: {
      gravity: { x: 0, y: 1.2 }, // Slightly higher gravity for arcade feel
      debug: false, // Set to false to keep it clean and toddler-friendly
      autoUpdate: false // Disable variable-step physics to eliminate micro-jitter
    }
  },
  scene: [GameScene]
};

new Phaser.Game(config);
