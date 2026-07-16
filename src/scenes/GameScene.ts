import Phaser from 'phaser';

export class GameScene extends Phaser.Scene {
  // Game Objects
  private ball!: Phaser.Physics.Matter.Sprite;
  private isGrounded: boolean = false;
  
  // Parallax Backgrounds
  private skyBg!: Phaser.GameObjects.TileSprite;
  private hillsBg!: Phaser.GameObjects.TileSprite;
  
  // Track Generation Properties
  private levelLength: number = 100; // Total columns in the level
  private blockWidth: number = 40;
  private blockHeight: number = 40;
  private terrainHeights: number[] = [];
  private spikeColumns: number[] = [];
  private levelBlocks: any[] = [];
  private levelStars: Phaser.GameObjects.Image[] = [];
  private levelSpikes: Phaser.Physics.Matter.Image[] = [];
  private flag!: Phaser.GameObjects.Image;
  private waterLine!: Phaser.GameObjects.TileSprite;
  
  // Gameplay State
  private score: number = 0;
  private health: number = 3;
  private isHit: boolean = false;
  private levelNumber: number = 1;
  private lastJumpTime: number = 0;
  private isLevelComplete: boolean = false;
  private bodyRemoved: boolean = false; // Flag to prevent duplicate physics body removal crashes
  
  // UI Elements
  private hearts: Phaser.GameObjects.Image[] = [];
  private scoreText!: Phaser.GameObjects.Text;
  private levelText!: Phaser.GameObjects.Text;
  
  // Autoplay & Keyboard Override State
  private autoplayOverrideActive: boolean = false;
  private lastInputTime: number = 0;
  
  // Inputs
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: {
    W: Phaser.Input.Keyboard.Key;
    A: Phaser.Input.Keyboard.Key;
    S: Phaser.Input.Keyboard.Key;
    D: Phaser.Input.Keyboard.Key;
  };

  constructor() {
    super('GameScene');
  }

  init() {
    // Retrieve persistent values from Registry if they exist, or set defaults
    if (!this.registry.has('level')) {
      this.registry.set('level', 1);
    }
    if (!this.registry.has('score')) {
      this.registry.set('score', 0);
    }
    if (!this.registry.has('health')) {
      this.registry.set('health', 3);
    }
    
    this.levelNumber = this.registry.get('level');
    this.score = this.registry.get('score');
    this.health = this.registry.get('health');
    
    this.isGrounded = false;
    this.isHit = false;
    this.isLevelComplete = false;
    this.autoplayOverrideActive = false;
    this.lastInputTime = 0;
    this.bodyRemoved = false; // Reset body removal status
    
    this.levelBlocks = [];
    this.levelStars = [];
    this.levelSpikes = [];
    this.spikeColumns = [];
    this.hearts = []; // Reset HUD hearts array on scene restart
  }

  preload() {
    // Load pre-copied images from public assets
    this.load.image('background', 'assets/background.png');
    this.load.image('player', 'assets/player.png');
  }

  create() {
    // 1. Create textures procedurally
    this.createProceduralTextures();
    
    // 2. Setup Background Parallax
    const worldWidth = this.levelLength * this.blockWidth;
    
    // Create sky layer (scrolling slowly, height 336px)
    this.skyBg = this.add.tileSprite(0, 0, worldWidth, 336, 'sky-texture');
    this.skyBg.setOrigin(0, 0);
    this.skyBg.setScrollFactor(0.05); // Parallax effect
    
    // Create hills layer (scrolling moderately, height 337px starting at Y=180)
    this.hillsBg = this.add.tileSprite(0, 180, worldWidth, 337, 'hills-texture');
    this.hillsBg.setOrigin(0, 0);
    this.hillsBg.setScrollFactor(0.3); // Parallax effect

    // 3. Generate Level Data
    this.generateLevelData();
    
    // 4. Build Level Blocks & Spikes in the Physics World
    this.buildLevelWorld();
    
    // 5. Spawn Water Hazard at the bottom
    this.waterLine = this.add.tileSprite(
      worldWidth / 2,
      700,
      worldWidth + 800,
      64,
      'water'
    );
    
    // 6. Spawn Main Character (Red Ball)
    this.spawnBall();
    
    // 7. Setup Camera (Disable pixel rounding and use strict follow to avoid camera lag/jitter)
    this.cameras.main.setBounds(0, 0, worldWidth, 720);
    this.cameras.main.startFollow(this.ball, false, 1.0, 1.0);
    this.cameras.main.setFollowOffset(-60, 60); // Offset so you can see more of the right side

    // 8. Setup Controls
    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      this.wasd = this.input.keyboard.addKeys({
        W: Phaser.Input.Keyboard.KeyCodes.W,
        A: Phaser.Input.Keyboard.KeyCodes.A,
        S: Phaser.Input.Keyboard.KeyCodes.S,
        D: Phaser.Input.Keyboard.KeyCodes.D
      }) as any;
    }

    // 9. Create UI Overlay
    this.createUI();
    this.updateHeartsUI(); // Sync the hearts HUD with current health registry!

    // 10. Collision Event Listeners
    this.setupCollisions();
  }

  update(_time: number, _delta: number) {
    // Step physics at a guaranteed fixed rate (60 FPS) to eliminate frame-rate delta jitter
    if (this.ball && this.ball.body) {
      this.matter.world.step(16.666);
    }

    if (this.isLevelComplete) return;

    // A. Animate water waves
    if (this.waterLine) {
      this.waterLine.tilePositionX += 0.4;
    }

    // B. Check grounding state mathematically (prevents compound body center-of-mass offsets)
    this.isGrounded = this.checkIsGrounded();

    // C. Check Keyboard inputs to detect manual override
    this.handleKeyboardInputs();

    // D. Run Autoplay logic if override is not active
    if (!this.autoplayOverrideActive && !this.isHit) {
      this.runAutoplayLogic();
    }

    // E. Expressions & Facial State Animations based on physics
    this.updateBallExpressions();

    // F. Level Completion checking
    if (this.ball && this.ball.x >= this.flag.x - 20) {
      this.completeLevel();
    }

    // G. Bottom Pit Hazard Checking
    if (this.ball && this.ball.y > 660 && !this.isHit) {
      this.handleWaterHit();
    }
  }

  // --- PROCEDURAL GRAPHICS GENERATION ---
  private createProceduralTextures() {
    const img = this.textures.get('background').getSourceImage() as HTMLImageElement;

    // A. Rotated Background Sky (rotated 90 degrees CW)
    if (!this.textures.exists('sky-texture')) {
      const canvas = this.textures.createCanvas('sky-texture', 1024, 336);
      if (canvas) {
        const ctx = canvas.getContext();
        
        ctx.save();
        ctx.translate(1024 / 2, 336 / 2);
        ctx.rotate(Math.PI / 2); // 90 degrees CW
        ctx.drawImage(img, 0, 0, 336, 1024, -336 / 2, -1024 / 2, 336, 1024);
        
        ctx.restore();
        canvas.refresh();
      }
    }

    // B. Rotated Background Hills (rotated 90 degrees CCW to point trees/huts UP)
    if (!this.textures.exists('hills-texture')) {
      const canvas = this.textures.createCanvas('hills-texture', 1024, 337);
      if (canvas) {
        const ctx = canvas.getContext();
        
        ctx.save();
        ctx.translate(1024 / 2, 337 / 2);
        ctx.rotate(-Math.PI / 2); // 90 degrees CCW
        ctx.drawImage(img, 336, 0, 337, 1024, -337 / 2, -1024 / 2, 337, 1024);
        
        ctx.restore();
        canvas.refresh();
      }
    }

    // C. Add high-precision cropped frames to player texture to avoid tight spritesheet leaking
    // We select complete, uncut circular ball components from the middle rows of the asset sheet.
    // Check if frames already exist to prevent duplicate frame crashes on scene restarts.
    const playerTexture = this.textures.get('player');
    if (playerTexture) {
      // frameName, sourceIndex, x, y, width, height
      if (!playerTexture.has('0')) {
        playerTexture.add('0', 0, 0, 60, 64, 64);      // Sprite 6: Smiling face (X=0, Y=60, W=64, H=64) - Uncut
      }
      if (!playerTexture.has('21')) {
        playerTexture.add('21', 0, 67, 194, 64, 64);  // Sprite 21: Sad/Dead face (X=67, Y=194, W=64, H=64) - Uncut
      }
      if (!playerTexture.has('33')) {
        playerTexture.add('33', 0, 0, 324, 64, 64);    // Sprite 33: Jump face (X=0, Y=324, W=64, H=64) - Uncut
      }
      if (!playerTexture.has('37')) {
        playerTexture.add('37', 0, 200, 130, 64, 64);  // Sprite 16: Fall face (X=200, Y=130, W=64, H=64) - Uncut
      }
    }

    // D. Grass Block
    if (!this.textures.exists('grass')) {
      const grass = this.textures.createCanvas('grass', 40, 40);
      if (grass) {
        const ctx = grass.getContext();
        // Soil base
        ctx.fillStyle = '#8c593b'; // Stylized clay brown
        ctx.fillRect(0, 0, 40, 40);
        
        // Soil texture spots
        ctx.fillStyle = '#73462b';
        ctx.fillRect(6, 16, 5, 5);
        ctx.fillRect(25, 26, 6, 6);
        ctx.fillRect(16, 30, 4, 4);
        
        // Grass Top
        ctx.fillStyle = '#4ade80'; // Bright light green
        ctx.fillRect(0, 0, 40, 12);
        
        // Grass Blades/Trim
        ctx.beginPath();
        ctx.fillStyle = '#22c55e'; // Dark green
        ctx.moveTo(0, 12);
        for (let i = 0; i <= 40; i += 8) {
          ctx.lineTo(i, 12);
          ctx.lineTo(i + 4, 16);
          ctx.lineTo(i + 8, 12);
        }
        ctx.fill();
        grass.refresh();
      }
    }

    // E. Dirt Block
    if (!this.textures.exists('dirt')) {
      const dirt = this.textures.createCanvas('dirt', 40, 40);
      if (dirt) {
        const ctx = dirt.getContext();
        ctx.fillStyle = '#73462b'; // Darker dirt brown
        ctx.fillRect(0, 0, 40, 40);
        
        ctx.fillStyle = '#5c351f';
        ctx.fillRect(10, 10, 7, 7);
        ctx.fillRect(22, 22, 5, 5);
        ctx.fillRect(4, 28, 4, 4);
        dirt.refresh();
      }
    }

    // F. Star Collectable
    if (!this.textures.exists('star')) {
      const star = this.textures.createCanvas('star', 32, 32);
      if (star) {
        const ctx = star.getContext();
        ctx.fillStyle = '#facc15'; // Glowing gold
        ctx.strokeStyle = '#eab308';
        ctx.lineWidth = 1.5;
        
        // Draw 5-point star
        ctx.beginPath();
        const cx = 16, cy = 16;
        const spikes = 5, outerRadius = 14, innerRadius = 6;
        let rot = Math.PI / 2 * 3;
        let x = cx, y = cy;
        const step = Math.PI / spikes;

        for (let i = 0; i < spikes; i++) {
          x = cx + Math.cos(rot) * outerRadius;
          y = cy + Math.sin(rot) * outerRadius;
          ctx.lineTo(x, y);
          rot += step;

          x = cx + Math.cos(rot) * innerRadius;
          y = cy + Math.sin(rot) * innerRadius;
          ctx.lineTo(x, y);
          rot += step;
        }
        ctx.lineTo(cx, cy - outerRadius);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        
        // Add a shine dot
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(13, 13, 2, 0, Math.PI * 2);
        ctx.fill();
        
        star.refresh();
      }
    }

    // G. Spike Hazard
    if (!this.textures.exists('spike')) {
      const spike = this.textures.createCanvas('spike', 40, 40);
      if (spike) {
        const ctx = spike.getContext();
        ctx.fillStyle = '#64748b'; // Slate steel
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 2;
        
        ctx.beginPath();
        ctx.moveTo(0, 40);
        ctx.lineTo(10, 10);
        ctx.lineTo(20, 40);
        ctx.lineTo(30, 10);
        ctx.lineTo(40, 40);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        spike.refresh();
      }
    }

    // H. Translucent Water
    if (!this.textures.exists('water')) {
      const water = this.textures.createCanvas('water', 128, 64);
      if (water) {
        const ctx = water.getContext();
        
        const grad = ctx.createLinearGradient(0, 0, 0, 64);
        grad.addColorStop(0, 'rgba(56, 189, 248, 0.7)'); // Sky 300 transparent
        grad.addColorStop(1, 'rgba(3, 105, 161, 0.9)'); // Sky 700
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 128, 64);
        
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = 2.5;
        ctx.moveTo(0, 8);
        ctx.bezierCurveTo(32, 0, 96, 16, 128, 8);
        ctx.stroke();
        water.refresh();
      }
    }

    // I. Target End Flag
    if (!this.textures.exists('flag')) {
      const flag = this.textures.createCanvas('flag', 32, 64);
      if (flag) {
        const ctx = flag.getContext();
        // Flagpole
        ctx.fillStyle = '#94a3b8'; // Light gray pole
        ctx.fillRect(4, 8, 4, 56);
        ctx.fillStyle = '#fbbf24'; // Golden ball on top
        ctx.beginPath();
        ctx.arc(6, 6, 4, 0, Math.PI * 2);
        ctx.fill();
        // Flag banner (red waving triangle)
        ctx.fillStyle = '#f87171'; // Red cloth
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(8, 10);
        ctx.bezierCurveTo(18, 5, 22, 15, 28, 15);
        ctx.lineTo(28, 28);
        ctx.bezierCurveTo(22, 28, 18, 18, 8, 23);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        flag.refresh();
      }
    }

    // J. Red UI Heart (Premium Glossy 3D Candy Red Design)
    if (!this.textures.exists('heart-filled')) {
      const heart = this.textures.createCanvas('heart-filled', 36, 36);
      if (heart) {
        const ctx = heart.getContext();
        
        // 1. Draw glowing drop shadow
        ctx.shadowColor = 'rgba(239, 68, 68, 0.45)';
        ctx.shadowBlur = 6;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 2.5;

        // 2. Draw Heart Path
        ctx.beginPath();
        ctx.moveTo(18, 10);
        ctx.bezierCurveTo(18, 4, 10, 4, 10, 10);
        ctx.bezierCurveTo(10, 17, 18, 25, 18, 30);
        ctx.bezierCurveTo(18, 25, 26, 17, 26, 10);
        ctx.bezierCurveTo(26, 4, 18, 4, 18, 10);
        ctx.closePath();

        // 3. Fill with rose-to-red radial/linear gradient
        const grad = ctx.createLinearGradient(0, 4, 0, 30);
        grad.addColorStop(0, '#ff4d79'); // Glowing hot pink-rose top
        grad.addColorStop(0.5, '#ef4444'); // Vivid red middle
        grad.addColorStop(1, '#b91c1c'); // Rich crimson shadow bottom
        ctx.fillStyle = grad;
        ctx.fill();

        // 4. Disable shadows for outline and glossy reflections
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        // Stroke Outline
        ctx.strokeStyle = '#7f1d1d';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // 5. Specular highlight (glossy bubbles reflection)
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.beginPath();
        ctx.arc(13.5, 8.5, 2.5, 0, Math.PI * 2); // Left lobe shine
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.beginPath();
        ctx.arc(22.5, 8.5, 1.5, 0, Math.PI * 2); // Right lobe shine
        ctx.fill();
        
        heart.refresh();
      }
    }

    // K. Empty UI Heart (Premium Glassmorphic Translucent Slot)
    if (!this.textures.exists('heart-empty')) {
      const heart = this.textures.createCanvas('heart-empty', 36, 36);
      if (heart) {
        const ctx = heart.getContext();
        
        // 1. Draw Heart Path
        ctx.beginPath();
        ctx.moveTo(18, 10);
        ctx.bezierCurveTo(18, 4, 10, 4, 10, 10);
        ctx.bezierCurveTo(10, 17, 18, 25, 18, 30);
        ctx.bezierCurveTo(18, 25, 26, 17, 26, 10);
        ctx.bezierCurveTo(26, 4, 18, 4, 18, 10);
        ctx.closePath();

        // 2. Fill with dark transparent slate glass
        ctx.fillStyle = 'rgba(15, 23, 42, 0.55)'; // Sleek semi-transparent slate
        ctx.fill();

        // 3. Draw glass highlight outline border
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // 4. Subtle inner gray placeholder dot
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.beginPath();
        ctx.arc(18, 10, 2, 0, Math.PI * 2);
        ctx.fill();
        
        heart.refresh();
      }
    }
  }

  // --- PROCEDURAL LEVEL GENERATION ---
  private generateLevelData() {
    this.terrainHeights = new Array(this.levelLength).fill(0);
    this.spikeColumns = [];

    const startLength = 16;
    const endLength = 15;
    const middleLength = this.levelLength - startLength - endLength;

    // 1. Spawn / Start Flat Area
    for (let i = 0; i < startLength; i++) {
      this.terrainHeights[i] = 5;
    }

    // 2. Middle Procedural Features
    let col = startLength;
    let lastFeature = '';

    while (col < startLength + middleLength) {
      const features = ['flat', 'hill', 'steps', 'gap', 'spikes'];
      let feature = Phaser.Utils.Array.GetRandom(features);
      
      // Prevent consecutive gaps
      if (lastFeature === 'gap' && feature === 'gap') {
        feature = 'flat';
      }
      lastFeature = feature;

      if (feature === 'flat') {
        const len = Phaser.Math.Between(4, 6);
        for (let i = 0; i < len; i++) {
          if (col + i < this.levelLength) {
            this.terrainHeights[col + i] = 5;
          }
        }
        col += len;
      }
      else if (feature === 'hill') {
        const len = Phaser.Math.Between(8, 12);
        // Sinusoidal arc
        for (let i = 0; i < len; i++) {
          if (col + i < this.levelLength) {
            const angle = (i / (len - 1)) * Math.PI;
            // Heights range from 5 up to 8 blocks
            const h = 5 + Math.round(Math.sin(angle) * 3);
            this.terrainHeights[col + i] = h;
          }
        }
        col += len;
      }
      else if (feature === 'steps') {
        // Steps climbing up and down
        const stepPattern = [5, 6, 7, 7, 6, 5];
        for (let i = 0; i < stepPattern.length; i++) {
          if (col + i < this.levelLength) {
            this.terrainHeights[col + i] = stepPattern[i];
          }
        }
        col += stepPattern.length;
      }
      else if (feature === 'gap') {
        const len = Phaser.Math.Between(2, 3); // 2-3 blocks wide pit
        for (let i = 0; i < len; i++) {
          if (col + i < this.levelLength) {
            this.terrainHeights[col + i] = 0; // Empty columns represent pits
          }
        }
        col += len;
      }
      else if (feature === 'spikes') {
        const len = Phaser.Math.Between(5, 7);
        for (let i = 0; i < len; i++) {
          if (col + i < this.levelLength) {
            this.terrainHeights[col + i] = 5;
            // Spawn spike on column x + 3
            if (i === 3) {
              this.spikeColumns.push(col + i);
            }
          }
        }
        col += len;
      }
    }

    // 3. Ending Flat Area
    for (let i = this.levelLength - endLength; i < this.levelLength; i++) {
      this.terrainHeights[i] = 5;
    }
  }

  private buildLevelWorld() {
    const startY = 720;
    
    // 1. Render all visual sprites (grass and dirt blocks) as standard, non-physics images.
    // This keeps drawing exactly the same, but has zero physics overhead.
    for (let col = 0; col < this.levelLength; col++) {
      const height = this.terrainHeights[col];
      if (height === 0) continue; // Skip generating blocks for gaps

      for (let row = 0; row < height; row++) {
        const x = col * this.blockWidth + this.blockWidth / 2;
        const y = startY - (row * this.blockHeight + this.blockHeight / 2);
        const texture = (row === height - 1) ? 'grass' : 'dirt';

        this.add.image(x, y, texture);
      }

      // Check if we should spawn spikes on top of the grass block
      if (this.spikeColumns.includes(col)) {
        const spikeX = col * this.blockWidth + this.blockWidth / 2;
        const spikeY = startY - (height * this.blockHeight) - 20; // Positioned precisely on top

        const spike = this.matter.add.image(spikeX, spikeY, 'spike', undefined, {
          isStatic: true,
          label: 'spike'
        });
        this.levelSpikes.push(spike);
      }

      // Procedural Star placement
      // Spawn star on a hill peak, or floating above gaps, or occasionally on flats
      let shouldSpawnStar = false;
      let starY = 0;
      
      if (height === 0 && col > 0 && this.terrainHeights[col - 1] > 0) {
        // Floating above the gap in the middle
        shouldSpawnStar = true;
        starY = startY - 5 * this.blockHeight - 60;
      } else if (height > 5 && col > 0 && col < this.levelLength - 1 && 
                 height > this.terrainHeights[col - 1] && height >= this.terrainHeights[col + 1]) {
        // On hill/step peak
        shouldSpawnStar = true;
        starY = startY - height * this.blockHeight - 60;
      } else if (height === 5 && Math.random() < 0.15 && col > 10 && col < this.levelLength - 10) {
        // Random chance on flat ground
        shouldSpawnStar = true;
        starY = startY - height * this.blockHeight - 60;
      }

      if (shouldSpawnStar) {
        const starX = col * this.blockWidth + this.blockWidth / 2;
        
        // Spawn as a static physics body but setting it as a sensor so the ball can roll through it
        const star = this.matter.add.image(starX, starY, 'star', undefined, {
          isStatic: true,
          isSensor: true,
          label: 'star'
        });

        // Add a smooth bobbing tween for premium visuals
        this.tweens.add({
          targets: star,
          y: starY - 12,
          duration: 1200 + Math.random() * 600,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut'
        });
        
        this.levelStars.push(star);
      }
    }

    // 2. Generate optimized, merged physics bodies for the ground to eliminate seams and micro-jiggles.
    // Group adjacent columns with the same height into single static physics boxes.
    let startCol = 0;
    while (startCol < this.levelLength) {
      const height = this.terrainHeights[startCol];
      if (height === 0) {
        startCol++;
        continue;
      }

      // Find consecutive columns of the same height
      let endCol = startCol;
      while (endCol + 1 < this.levelLength && this.terrainHeights[endCol + 1] === height) {
        endCol++;
      }

      // Compute physical rectangle boundaries
      const segmentWidth = (endCol - startCol + 1) * this.blockWidth;
      const segmentHeight = height * this.blockHeight;
      const x = (startCol * this.blockWidth) + (segmentWidth / 2);
      const y = startY - (segmentHeight / 2);

      // Create single static rectangle physics body (invisible, as rendering is already done above)
      const block = this.matter.add.rectangle(x, y, segmentWidth, segmentHeight, {
        isStatic: true,
        label: 'ground',
        friction: 0.1,
        restitution: 0.2
      });

      this.levelBlocks.push(block);

      startCol = endCol + 1;
    }

    // Spawn final Level End Flag
    const flagCol = this.levelLength - 5;
    const flagHeight = this.terrainHeights[flagCol];
    const flagX = flagCol * this.blockWidth + this.blockWidth / 2;
    const flagY = startY - (flagHeight * this.blockHeight) - 32;

    this.flag = this.add.image(flagX, flagY, 'flag');
  }

  // --- SPAWN CHARACTER ---
  private spawnBall() {
    const spawnX = 5 * this.blockWidth;
    const spawnY = 720 - 5 * this.blockHeight - 80;

    // 1. Create a standard sprite first to preserve its square 1:1 aspect ratio
    this.ball = this.add.sprite(spawnX, spawnY, 'player', '0') as any;
    
    // 2. Attach Matter physics to the sprite
    this.matter.add.gameObject(this.ball);
    
    // 3. Set the physics body to a circle (radius 26) centered on the sprite.
    // By doing this instead of passing it in the sprite builder, we bypass Phaser's
    // auto-scaler bug, which squashes the sprite based on the original sheet's dimensions.
    this.ball.setCircle(26);
    
    // 4. Configure physics properties
    this.ball.setFriction(0.12);      // Friction lets it roll rather than slide
    this.ball.setBounce(0.35);        // Gentle cartoon bounce
    this.ball.setDensity(0.0018);     // Correct weight density
    
    // 5. Let it rotate naturally! Removing setFixedRotation lets Matter's physics
    // engine drive the rotation. The face spins in perfect synchronization with the ground.
  }

  // --- MATHEMATICAL GROUND CHECKING ---
  private checkIsGrounded(): boolean {
    if (!this.ball || !this.ball.body) return false;
    
    // Check vertical velocity (if moving vertically fast, we are not grounded)
    const velocity = (this.ball.body as any).velocity;
    if (velocity && Math.abs(velocity.y) > 1.8) {
      return false;
    }

    const colIndex = Math.floor(this.ball.x / this.blockWidth);
    const currentHeight = this.terrainHeights[colIndex] || 0;
    const currentGroundY = 720 - currentHeight * this.blockHeight;
    
    const ballRadius = 26;
    const threshold = 8; // tolerance in pixels

    // 1. Direct ground check
    if (currentHeight > 0 && Math.abs((this.ball.y + ballRadius) - currentGroundY) <= threshold) {
      return true;
    }
    
    // 2. Check left adjacent column (for smooth rolling transitions)
    const colLeft = colIndex - 1;
    const leftHeight = this.terrainHeights[colLeft] || 0;
    const leftGroundY = 720 - leftHeight * this.blockHeight;
    if (leftHeight > 0 && Math.abs((this.ball.y + ballRadius) - leftGroundY) <= threshold) {
      if (Math.abs(this.ball.x - (colIndex * this.blockWidth)) < ballRadius) {
        return true;
      }
    }

    // 3. Check right adjacent column (for smooth rolling transitions)
    const colRight = colIndex + 1;
    const rightHeight = this.terrainHeights[colRight] || 0;
    const rightGroundY = 720 - rightHeight * this.blockHeight;
    if (rightHeight > 0 && Math.abs((this.ball.y + ballRadius) - rightGroundY) <= threshold) {
      if (Math.abs(this.ball.x - (colRight * this.blockWidth)) < ballRadius) {
        return true;
      }
    }

    return false;
  }

  // --- INPUT CONTROLS ---
  private handleKeyboardInputs() {
    let inputDetected = false;

    if (!this.ball || !this.ball.body || this.isHit || this.isLevelComplete) return;

    // 1. Move Left - apply direct torque to roll the ball
    if (this.cursors.left.isDown || this.wasd.A.isDown) {
      inputDetected = true;
      (this.ball.body as any).torque = -0.05; // apply torque for realistic rolling physics
      this.ball.applyForce(new Phaser.Math.Vector2(-0.001, 0));
    }
    // 2. Move Right - apply torque
    else if (this.cursors.right.isDown || this.wasd.D.isDown) {
      inputDetected = true;
      (this.ball.body as any).torque = 0.05;
      this.ball.applyForce(new Phaser.Math.Vector2(0.001, 0));
    }

    // 3. Jump
    if ((Phaser.Input.Keyboard.JustDown(this.cursors.up) || 
         Phaser.Input.Keyboard.JustDown(this.cursors.space) || 
         Phaser.Input.Keyboard.JustDown(this.wasd.W)) && 
         this.isGrounded && this.time.now > this.lastJumpTime + 550) {
      inputDetected = true;
      this.triggerJump();
    }

    if (inputDetected) {
      this.autoplayOverrideActive = true;
      this.lastInputTime = this.time.now;
    } else {
      // Return to simulation autoplay mode if no keyboard input is registered for 3 seconds
      if (this.autoplayOverrideActive && this.time.now - this.lastInputTime > 3000) {
        this.autoplayOverrideActive = false;
        
        // Show a temporary visual floaty text: "Autoplay Active"
        this.showPopupText(this.ball.x, this.ball.y - 40, 'Simulation Mode Active', '#38bdf8');
      }
    }
  }

  // --- AUTOPLAY / SIMULATION LOGIC ---
  private runAutoplayLogic() {
    if (!this.ball || !this.ball.body || this.isHit || this.isLevelComplete) return;

    // Apply steady forward rolling torque instead of forcing static angular velocity.
    // This allows the physics engine to naturally sync rotation with the ground via friction!
    (this.ball.body as any).torque = 0.05; // Sped up to 0.05 as requested

    // If ball is stuck, apply a small push force
    const velocity = (this.ball.body as any).velocity;
    if (velocity && velocity.x < 0.6 && this.isGrounded) { // Stuck threshold adjusted for 0.05 speed
      this.ball.applyForce(new Phaser.Math.Vector2(0.0035, 0)); // Stuck recovery force adjusted
    }

    // 2. Grid Look-Ahead for Gaps, Pits, Spikes, and Obstacles
    const colIndex = Math.floor(this.ball.x / this.blockWidth);
    
    // Inspect upcoming columns (1, 2, and 3 steps ahead)
    const nextCol1 = colIndex + 1;
    const nextCol2 = colIndex + 2;
    const nextCol3 = colIndex + 3;

    const currentHeight = this.terrainHeights[colIndex] || 5;
    const h1 = this.terrainHeights[nextCol1] !== undefined ? this.terrainHeights[nextCol1] : 5;
    const h2 = this.terrainHeights[nextCol2] !== undefined ? this.terrainHeights[nextCol2] : 5;
    const h3 = this.terrainHeights[nextCol3] !== undefined ? this.terrainHeights[nextCol3] : 5;

    let shouldJump = false;

    // Case A: Approaching a pit/gap in the ground ahead
    if (h1 === 0 || h2 === 0 || h3 === 0) {
      shouldJump = true;
    }
    
    // Case B: Approaching an obstacle/wall/block higher than the current height
    if (h1 > currentHeight) {
      shouldJump = true;
    }

    // Case C: Approaching spikes ahead
    if (this.spikeColumns.includes(nextCol1) || this.spikeColumns.includes(nextCol2) || this.spikeColumns.includes(nextCol3)) {
      shouldJump = true;
    }

    // Trigger jump if needed, grounded, and off jump cooldown
    if (shouldJump && this.isGrounded && this.time.now > this.lastJumpTime + 480) {
      this.triggerJump();
    }
  }

  private triggerJump() {
    this.ball.setVelocityY(-9.5);
    this.lastJumpTime = this.time.now;
    this.isGrounded = false;
  }

  private updateBallExpressions() {
    if (!this.ball || !this.ball.body || this.isHit || this.isLevelComplete) return;

    // We only use 2 expressions: Normal smiling face ('0') and Dead face ('21') upon spike/water contact.
    this.ball.setFrame('0');
  }

  // --- COLLISION LOGIC ---
  private setupCollisions() {
    // Remove any existing listeners first to prevent duplicates/memory leaks on scene restart
    this.matter.world.off('collisionstart');
    
    this.matter.world.on('collisionstart', (event: Phaser.Physics.Matter.Events.CollisionStartEvent) => {
      event.pairs.forEach(pair => {
        const bodyA = pair.bodyA;
        const bodyB = pair.bodyB;

        // 1. Star Collection
        if (bodyA.label === 'star' || bodyB.label === 'star') {
          const starBody = bodyA.label === 'star' ? bodyA : bodyB;
          const starGameObject = starBody.gameObject as Phaser.GameObjects.Image;
          if (starGameObject && starGameObject.active) {
            this.collectStar(starGameObject);
          }
        }

        // 2. Spike Contact
        if ((bodyA.label === 'ballCircle' && bodyB.label === 'spike') ||
            (bodyB.label === 'ballCircle' && bodyA.label === 'spike')) {
          this.handleSpikeHit();
        }
      });
    });
  }

  private collectStar(starSprite: Phaser.GameObjects.Image) {
    // Disable and hide star
    starSprite.setActive(false);
    starSprite.setVisible(false);
    
    // Remove Matter body safely
    if (starSprite.body) {
      this.matter.world.remove(starSprite.body as any);
    }

    // Increment score and registry
    this.score++;
    this.registry.set('score', this.score);
    this.scoreText.setText(`Stars: ${this.score}`);

    // Visual score popup animation
    this.showPopupText(starSprite.x, starSprite.y - 20, '+1', '#facc15');
  }

  private handleSpikeHit() {
    if (this.isHit || this.isLevelComplete) return;
    this.isHit = true;
    this.health--;

    this.registry.set('health', this.health);
    this.updateHeartsUI();
    this.ball.setFrame('21'); // Dead/sad face

    if (this.health <= 0) {
      // Remove physics body so it freezes safely and prevent double-remove crashes
      if (this.ball.body && !this.bodyRemoved) {
        this.matter.world.remove(this.ball.body);
        this.bodyRemoved = true;
      }
      this.ball.setRotation(0);
      this.triggerGameOver();
      return;
    }

    // Bounce ball backward as a feedback mechanism
    this.ball.setVelocity(-3, -5);

    // Visual red hit flash
    this.tweens.add({
      targets: this.ball,
      alpha: 0.2,
      duration: 100,
      yoyo: true,
      repeat: 4,
      onComplete: () => {
        this.ball.alpha = 1;
        this.isHit = false;
      }
    });
  }

  private handleWaterHit() {
    if (this.isHit || this.isLevelComplete) return;
    this.isHit = true;
    this.health--;
    
    this.registry.set('health', this.health);
    this.updateHeartsUI();
    
    // Dead face oriented perfectly straight
    this.ball.setFrame('21'); 
    this.ball.setRotation(0);  // Make the dead face right-side up

    // Safely remove the physics body so the ball freezes in place instantly and never crashes Matter
    if (this.ball.body && !this.bodyRemoved) {
      this.matter.world.remove(this.ball.body);
      this.bodyRemoved = true;
    }

    // Red flash
    this.tweens.add({
      targets: this.ball,
      alpha: 0.2,
      duration: 100,
      yoyo: true,
      repeat: 4,
      onComplete: () => {
        if (this.health <= 0) {
          this.triggerGameOver();
        } else {
          // Restart current level keeping the remaining hearts
          this.showPopupText(this.ball.x, this.ball.y - 60, 'Restarting!', '#ef4444');
          this.time.delayedCall(800, () => {
            this.restartLevel(false);
          });
        }
      }
    });
  }

  private triggerGameOver() {
    this.showPopupText(this.ball.x, this.ball.y - 60, 'GAME OVER', '#ef4444');
    
    // Safely remove physics body to freeze on game over and prevent double-remove crashes
    if (this.ball.body && !this.bodyRemoved) {
      this.matter.world.remove(this.ball.body);
      this.bodyRemoved = true;
    }
    this.ball.setRotation(0);
    
    this.time.delayedCall(1500, () => {
      // Reset back to Level 1 and 0 score
      this.registry.set('level', 1);
      this.registry.set('score', 0);
      this.registry.set('health', 3);
      this.scene.restart();
    });
  }

  private completeLevel() {
    if (this.isLevelComplete) return;
    this.isLevelComplete = true;

    // Victory confetti burst
    this.createConfettiBurst();

    // Visual text
    this.showPopupText(this.ball.x, this.ball.y - 80, 'Level Clear!', '#22c55e', '28px');

    this.time.delayedCall(2000, () => {
      this.restartLevel(true);
    });
  }

  private restartLevel(incrementLevel: boolean) {
    if (incrementLevel) {
      this.registry.set('level', this.levelNumber + 1);
      this.registry.set('health', 3); // Reset health to 3 on new level
    } else {
      this.registry.set('health', this.health); // Maintain current health on restart
    }
    this.scene.restart();
  }

  // --- UI AND TEXT HELPERS ---
  private createUI() {
    const screenWidth = this.cameras.main.width;

    // 1. Health Hearts (Centered top)
    const startX = screenWidth / 2 - 36;
    for (let i = 0; i < 3; i++) {
      const heart = this.add.image(startX + i * 36, 40, 'heart-filled');
      heart.setScrollFactor(0); // Pin to camera screen
      this.hearts.push(heart);
    }

    // 2. Stars Score Indicator (Top Left)
    this.scoreText = this.add.text(16, 26, `Stars: ${this.score}`, {
      fontFamily: 'Outfit, Inter, sans-serif',
      fontSize: '20px',
      color: '#ffffff',
      stroke: '#0d0f14',
      strokeThickness: 4,
      fontStyle: 'bold'
    });
    this.scoreText.setScrollFactor(0);

    // 3. Dynamic Track Title (Top Right)
    this.levelText = this.add.text(screenWidth - 16, 26, `Level ${this.levelNumber}`, {
      fontFamily: 'Outfit, Inter, sans-serif',
      fontSize: '18px',
      color: '#60a5fa', // Blue 400
      stroke: '#0d0f14',
      strokeThickness: 4,
      fontStyle: 'bold'
    });
    this.levelText.setOrigin(1, 0); // Align right
    this.levelText.setScrollFactor(0);

    // Overlay Header: "Level X - Simulation Mode" / "Manual Mode"
    const subText = this.add.text(screenWidth - 16, 50, this.autoplayOverrideActive ? 'Manual Override' : 'Simulation Mode', {
      fontFamily: 'Outfit, Inter, sans-serif',
      fontSize: '11px',
      color: this.autoplayOverrideActive ? '#f87171' : '#34d399', // Red-400 vs Emerald-400
      stroke: '#0d0f14',
      strokeThickness: 3,
      fontStyle: 'bold'
    });
    subText.setOrigin(1, 0);
    subText.setScrollFactor(0);

    // Make sure we updates subText when mode changes
    this.registry.values.onModeChange = (manual: boolean) => {
      subText.setText(manual ? 'Manual Override' : 'Simulation Mode');
      subText.setColor(manual ? '#f87171' : '#34d399');
    };
  }

  private updateHeartsUI() {
    for (let i = 0; i < 3; i++) {
      if (i < this.health) {
        this.hearts[i].setTexture('heart-filled');
      } else {
        this.hearts[i].setTexture('heart-empty');
      }
    }
  }

  private showPopupText(x: number, y: number, textStr: string, colorHex: string, size: string = '20px') {
    const pop = this.add.text(x, y, textStr, {
      fontFamily: 'Outfit, Inter, sans-serif',
      fontSize: size,
      color: colorHex,
      stroke: '#0d0f14',
      strokeThickness: 4,
      fontStyle: 'bold'
    });
    pop.setOrigin(0.5);

    this.tweens.add({
      targets: pop,
      y: y - 50,
      alpha: 0,
      duration: 1200,
      ease: 'Power2',
      onComplete: () => pop.destroy()
    });

    // Update UI status mode if we are doing a simulation mode switch
    if (textStr.includes('Active') || textStr.includes('Override')) {
      const modeChangeCb = this.registry.values.onModeChange;
      if (modeChangeCb) {
        modeChangeCb(this.autoplayOverrideActive);
      }
    }
  }

  private createConfettiBurst() {
    const colors = [0xfff59d, 0xff8a80, 0x82b1ff, 0xb9f6ca, 0xe040fb, 0xffb74d];
    
    for (let i = 0; i < 40; i++) {
      const particle = this.add.circle(
        this.ball.x + Phaser.Math.Between(-15, 15),
        this.ball.y + Phaser.Math.Between(-15, 15),
        Phaser.Math.Between(4, 8),
        Phaser.Utils.Array.GetRandom(colors)
      );

      // Simple kinematic gravity and velocity for confetti
      const vx = Phaser.Math.Between(-6, 6);
      const vy = Phaser.Math.Between(-10, -3);
      
      this.tweens.add({
        targets: particle,
        x: particle.x + vx * 20,
        y: particle.y + vy * 20 + 300, // curve downwards
        alpha: 0,
        scale: 0.2,
        duration: 1500,
        onComplete: () => particle.destroy()
      });
    }
  }
}
