
import React, { useRef, useEffect, useCallback, useState } from 'react';
import { GameState, Player, Platform, CharacterType, Particle, PowerUpType, Ripple } from '../types';
import { 
  CANVAS_WIDTH, 
  CANVAS_HEIGHT, 
  GRAVITY, 
  JUMP_STRENGTH, 
  PLAYER_SIZE, 
  PLATFORM_WIDTH, 
  PLATFORM_HEIGHT, 
  COLORS,
  FRICTION,
  POWERUP_SIZE,
  POWERUP_SPAWN_CHANCE,
  POWERUP_DURATION,
  BACKGROUND_LOGO_URL,
  BACKGROUND_MUSIC_URL
} from '../constants';

interface GameCanvasProps {
  gameState: GameState;
  characterType: CharacterType;
  onScoreUpdate: (score: number) => void;
  onGameOver: () => void;
  resetTrigger: number;
  isMuted: boolean;
}

export const GameCanvas: React.FC<GameCanvasProps> = ({ 
  gameState, 
  characterType, 
  onScoreUpdate, 
  onGameOver,
  resetTrigger,
  isMuted
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  
  // BGM Audio Element Ref
  const bgmRef = useRef<HTMLAudioElement | null>(null);

  // Game Loop Timing Refs
  const lastTimeRef = useRef<number>(0);
  const accumulatorRef = useRef<number>(0);
  const FIXED_TIMESTEP = 1000 / 60; // Target exactly 60 physics updates per second
  const MAX_DELTA_TIME = 250; // Cap frame time to prevent spiraling on lag
  
  // Refs to hold latest callback functions
  const onScoreUpdateRef = useRef(onScoreUpdate);
  const onGameOverRef = useRef(onGameOver);

  useEffect(() => {
    onScoreUpdateRef.current = onScoreUpdate;
    onGameOverRef.current = onGameOver;
  }, [onScoreUpdate, onGameOver]);

  // Mutable game state
  const playerRef = useRef<Player>({
    x: CANVAS_WIDTH / 2 - PLAYER_SIZE / 2,
    y: CANVAS_HEIGHT - 150,
    vx: 0,
    vy: 0,
    width: PLAYER_SIZE,
    height: PLAYER_SIZE,
    type: characterType,
    isJumping: false,
    hasShield: false,
    doubleJumpActive: false,
    doubleJumpUsed: false,
    doubleJumpEndTime: 0,
    scoreMultiplierActive: false,
    scoreMultiplierEndTime: 0,
    isGiant: false,
    giantEndTime: 0,
    isBoosting: false,
    boosterEndTime: 0
  });
  
  const platformsRef = useRef<Platform[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const ripplesRef = useRef<Ripple[]>([]);
  const scoreRef = useRef(0);
  const keysPressed = useRef<{ [key: string]: boolean }>({});
  const frameCountRef = useRef(0);
  
  // Power-up timers
  const doubleJumpTimerRef = useRef<number | null>(null);
  const multiplierTimerRef = useRef<number | null>(null);
  const giantTimerRef = useRef<number | null>(null);
  const boosterTimerRef = useRef<number | null>(null);

  // --- Sound Effects & Music ---
  const musicGainRef = useRef<GainNode | null>(null);

  // Initialize Audio Context for SFX
  const initAudio = () => {
    if (!audioCtxRef.current) {
      const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContext) {
        audioCtxRef.current = new AudioContext();
        musicGainRef.current = audioCtxRef.current.createGain();
        musicGainRef.current.connect(audioCtxRef.current.destination);
        musicGainRef.current.gain.value = isMuted ? 0 : 0.05;
      }
    }
    if (audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume();
    }
    
    // Also try to start BGM if permitted
    if (gameState === GameState.PLAYING && bgmRef.current && bgmRef.current.paused && BACKGROUND_MUSIC_URL) {
        bgmRef.current.play().catch(e => console.log("BGM play prevented:", e));
    }
  };

  // Setup BGM Audio Element
  useEffect(() => {
    if (bgmRef.current) {
        bgmRef.current.pause();
        bgmRef.current = null;
    }

    if (BACKGROUND_MUSIC_URL) {
        bgmRef.current = new Audio(BACKGROUND_MUSIC_URL);
        bgmRef.current.loop = true;
        bgmRef.current.volume = 0.4; // Default volume
    }
    
    return () => {
        if (bgmRef.current) {
            bgmRef.current.pause();
            bgmRef.current = null;
        }
    };
  }, [BACKGROUND_MUSIC_URL]);

  // Handle Mute for BGM and SFX
  useEffect(() => {
    if (musicGainRef.current && audioCtxRef.current) {
        musicGainRef.current.gain.setValueAtTime(isMuted ? 0 : 0.05, audioCtxRef.current.currentTime);
    }
    if (bgmRef.current) {
        bgmRef.current.muted = isMuted;
    }
  }, [isMuted]);

  // Handle Play/Pause BGM based on GameState
  useEffect(() => {
    if (!bgmRef.current || !BACKGROUND_MUSIC_URL) return;

    if (gameState === GameState.PLAYING) {
        const playPromise = bgmRef.current.play();
        if (playPromise !== undefined) {
            playPromise.catch(error => {
                console.log("Auto-play prevented by browser policy");
            });
        }
    } else {
        bgmRef.current.pause();
        if (gameState === GameState.START) {
            bgmRef.current.currentTime = 0;
        }
    }
  }, [gameState]);

  const playSound = (type: 'jump' | 'die' | 'powerup' | 'shield' | 'doublejump' | 'collect_shield' | 'collect_wings' | 'collect_star' | 'collect_mushroom' | 'collect_rocket') => {
    if (!audioCtxRef.current || isMuted) return;
    try {
      const ctx = audioCtxRef.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      const t = ctx.currentTime;

      if (type === 'jump') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(300, t);
        osc.frequency.exponentialRampToValueAtTime(600, t + 0.1);
        gain.gain.setValueAtTime(0.1, t);
        gain.gain.exponentialRampToValueAtTime(0.01, t + 0.1);
        osc.start();
        osc.stop(t + 0.1);
      } else if (type === 'die') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(200, t);
        osc.frequency.exponentialRampToValueAtTime(50, t + 0.5);
        gain.gain.setValueAtTime(0.1, t);
        gain.gain.linearRampToValueAtTime(0, t + 0.5);
        osc.start();
        osc.stop(t + 0.5);
      } else if (type === 'powerup') {
        // Generic Fallback
        osc.type = 'sine';
        osc.frequency.setValueAtTime(600, t);
        osc.frequency.linearRampToValueAtTime(1200, t + 0.1);
        gain.gain.setValueAtTime(0.1, t);
        gain.gain.linearRampToValueAtTime(0, t + 0.2);
        osc.start();
        osc.stop(t + 0.2);
      } else if (type === 'shield') {
         osc.type = 'square';
         osc.frequency.setValueAtTime(100, t);
         osc.frequency.linearRampToValueAtTime(300, t + 0.2);
         gain.gain.setValueAtTime(0.05, t);
         gain.gain.linearRampToValueAtTime(0, t + 0.3);
         osc.start();
         osc.stop(t + 0.3);
      } else if (type === 'doublejump') {
         osc.type = 'triangle';
         osc.frequency.setValueAtTime(400, t);
         osc.frequency.exponentialRampToValueAtTime(800, t + 0.1);
         gain.gain.setValueAtTime(0.1, t);
         gain.gain.exponentialRampToValueAtTime(0.01, t + 0.15);
         osc.start();
         osc.stop(t + 0.15);
      } else if (type === 'collect_shield') {
         osc.type = 'square';
         osc.frequency.setValueAtTime(300, t);
         osc.frequency.linearRampToValueAtTime(600, t + 0.15);
         gain.gain.setValueAtTime(0.1, t);
         gain.gain.linearRampToValueAtTime(0, t + 0.3);
         osc.start();
         osc.stop(t + 0.3);
      } else if (type === 'collect_wings') {
         osc.type = 'sine';
         osc.frequency.setValueAtTime(400, t);
         osc.frequency.exponentialRampToValueAtTime(1000, t + 0.2);
         gain.gain.setValueAtTime(0.1, t);
         gain.gain.exponentialRampToValueAtTime(0.01, t + 0.2);
         osc.start();
         osc.stop(t + 0.2);
      } else if (type === 'collect_star') {
         osc.type = 'triangle';
         osc.frequency.setValueAtTime(800, t);
         osc.frequency.setValueAtTime(1200, t + 0.05);
         gain.gain.setValueAtTime(0.1, t);
         gain.gain.linearRampToValueAtTime(0, t + 0.3);
         osc.start();
         osc.stop(t + 0.3);
      } else if (type === 'collect_mushroom') {
         osc.type = 'sawtooth';
         osc.frequency.setValueAtTime(150, t);
         osc.frequency.exponentialRampToValueAtTime(400, t + 0.4);
         gain.gain.setValueAtTime(0.08, t);
         gain.gain.linearRampToValueAtTime(0, t + 0.4);
         osc.start();
         osc.stop(t + 0.4);
      } else if (type === 'collect_rocket') {
         // Rocket Sound
         osc.type = 'sawtooth';
         osc.frequency.setValueAtTime(200, t);
         osc.frequency.exponentialRampToValueAtTime(800, t + 1.0);
         gain.gain.setValueAtTime(0.1, t);
         gain.gain.exponentialRampToValueAtTime(0.01, t + 1.5);
         osc.start();
         osc.stop(t + 1.5);
      }
    } catch (e) {}
  };

  const drawCharacter = (ctx: CanvasRenderingContext2D, p: Player) => {
    const bodyColor = p.type === CharacterType.YELLOW ? COLORS.yellowBody : COLORS.blueBody;
    const now = performance.now();
    
    ctx.save();
    ctx.translate(p.x, p.y);

    // Blinking Warning Logic (Booster & Giant - Body Blink)
    let bodyAlpha = 1.0;
    
    // Check Booster Warning (last 3s)
    if (p.isBoosting && p.boosterEndTime) {
        const timeLeft = p.boosterEndTime - now;
        if (timeLeft < 3000 && timeLeft > 0) {
            if (Math.floor(timeLeft / 100) % 2 === 0) bodyAlpha = 0.5;
        }
    }
    
    // Check Giant Warning (last 3s)
    if (p.isGiant && p.giantEndTime) {
        const timeLeft = p.giantEndTime - now;
        if (timeLeft < 3000 && timeLeft > 0) {
            if (Math.floor(timeLeft / 100) % 2 === 0) bodyAlpha = 0.5;
        }
    }

    ctx.globalAlpha = bodyAlpha;

    // PowerUp Auras
    if (p.hasShield) {
        ctx.strokeStyle = COLORS.shield;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.width/2, p.height/2, p.width * 0.8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = COLORS.shield + '33'; 
        ctx.fill();
    }
    if (p.doubleJumpActive) {
        let wingColor = 'rgba(255, 255, 255, 0.5)';
        // Warning flash for Double Jump (Last 3s)
        if (p.doubleJumpEndTime && p.doubleJumpEndTime - now < 3000 && p.doubleJumpEndTime > now) {
             if (Math.floor((p.doubleJumpEndTime - now) / 150) % 2 === 0) {
                 wingColor = 'rgba(239, 68, 68, 0.8)'; // Flash Red
             }
        }
        
        ctx.fillStyle = wingColor;
        // Tiny wings
        ctx.beginPath();
        ctx.moveTo(-10, 10); ctx.lineTo(-20, -5); ctx.lineTo(0, 5);
        ctx.moveTo(p.width + 10, 10); ctx.lineTo(p.width + 20, -5); ctx.lineTo(p.width, 5);
        ctx.fill();
    }
    if (p.scoreMultiplierActive) {
        let textColor = COLORS.multiplier;
        // Warning flash for Multiplier (Last 3s)
        if (p.scoreMultiplierEndTime && p.scoreMultiplierEndTime - now < 3000 && p.scoreMultiplierEndTime > now) {
             if (Math.floor((p.scoreMultiplierEndTime - now) / 150) % 2 === 0) {
                 textColor = '#EF4444'; // Flash Red
             }
        }

        ctx.fillStyle = textColor;
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText('x2', p.width + 5, 0);
    }
    if (p.isBoosting) {
        // Rocket on back
        ctx.font = '20px Fredoka';
        ctx.textAlign = 'center';
        ctx.fillText('🚀', p.width / 2, -10);
    }
    
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const time = frameCountRef.current * 0.2;
    const isMoving = Math.abs(p.vx) > 0.1;
    const legOffset = (isMoving && gameState === GameState.PLAYING) ? Math.sin(time) * 3 : 0;
    const armOffset = (isMoving && gameState === GameState.PLAYING) ? Math.cos(time) * 5 : 0;

    // Legs
    ctx.beginPath();
    ctx.moveTo(p.width * 0.3, p.height * 0.7); 
    ctx.lineTo(p.width * 0.2, p.height + (legOffset > 0 ? -legOffset : legOffset)); 
    ctx.moveTo(p.width * 0.7, p.height * 0.7);
    ctx.lineTo(p.width * 0.8, p.height + (legOffset < 0 ? legOffset : -legOffset));
    ctx.stroke();

    // Arms
    ctx.beginPath();
    ctx.moveTo(p.width * 0.1, p.height * 0.6);
    ctx.lineTo(-5, p.height * 0.4 + armOffset);
    ctx.moveTo(p.width * 0.9, p.height * 0.6);
    ctx.lineTo(p.width + 5, p.height * 0.4 - armOffset);
    ctx.stroke();

    // Body
    const isFacingLeft = p.vx < -0.1;
    if (isFacingLeft) {
        ctx.translate(p.width, 0);
        ctx.scale(-1, 1);
    }

    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.roundRect(0, 0, p.width, p.height, 8);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.1)';
    ctx.beginPath();
    ctx.roundRect(0, p.height - 5, p.width, 5, 4);
    ctx.fill();
    ctx.fillStyle = bodyColor;

    ctx.beginPath();
    ctx.arc(p.width / 2, 0, 8, Math.PI, 0); 
    ctx.fill();
    
    ctx.beginPath();
    if (p.type === CharacterType.YELLOW) {
        ctx.arc(p.width, p.height / 2, 8, -Math.PI/2, Math.PI/2);
    } else {
        ctx.arc(0, p.height / 2, 8, Math.PI/2, -Math.PI/2);
    }
    ctx.fill();

    // Eyes
    const eyeXOffset = 0; 
    ctx.fillStyle = '#1F2937'; 
    ctx.beginPath();
    ctx.ellipse(p.width * 0.35 + eyeXOffset, p.height * 0.4, 3, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(p.width * 0.65 + eyeXOffset, p.height * 0.4, 3, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    
    ctx.fillStyle = '#FFF';
    ctx.beginPath();
    ctx.arc(p.width * 0.35 + eyeXOffset - 1, p.height * 0.4 - 1, 1.5, 0, Math.PI * 2);
    ctx.arc(p.width * 0.65 + eyeXOffset - 1, p.height * 0.4 - 1, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#F472B6';
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.arc(p.width * 0.2 + eyeXOffset, p.height * 0.5, 4, 0, Math.PI * 2);
    ctx.arc(p.width * 0.8 + eyeXOffset, p.height * 0.5, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Smile
    ctx.strokeStyle = '#1F2937';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(p.width / 2 + eyeXOffset, p.height * 0.48, 6, 0.4, Math.PI - 0.4);
    ctx.stroke();

    // Lightning Bolt
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    const bx = p.width / 2;
    const by = p.height * 0.75;
    const scale = 0.8;
    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(scale, scale);
    ctx.moveTo(0, -6);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-1, 0);
    ctx.lineTo(-2, 6);
    ctx.lineTo(4, -1);
    ctx.lineTo(1, -1);
    ctx.lineTo(3, -6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();

    // Draw countdown text for Booster
    if (p.isBoosting && p.boosterEndTime) {
        const timeLeft = p.boosterEndTime - now;
        if (timeLeft < 3000 && timeLeft > 0) {
             const secondsLeft = Math.ceil(timeLeft / 1000);
             ctx.save();
             ctx.fillStyle = '#EF4444'; 
             ctx.strokeStyle = '#FFFFFF';
             ctx.lineWidth = 2;
             ctx.font = 'bold 24px sans-serif';
             ctx.textAlign = 'center';
             
             // Add a scale pulse
             const scale = 1 + Math.sin(now * 0.02) * 0.2;
             ctx.translate(p.x + p.width / 2, p.y - 25);
             ctx.scale(scale, scale);
             
             // Show WARNING if less than 1s, otherwise show number
             const displayText = secondsLeft <= 1 ? "WARNING!" : secondsLeft.toString() + 's';
             
             ctx.strokeText(displayText, 0, 0);
             ctx.fillText(displayText, 0, 0);
             ctx.restore();
        }
    }
  };

  // --- Game Logic ---

  const resetGame = useCallback(() => {
    initAudio();

    if (doubleJumpTimerRef.current) clearTimeout(doubleJumpTimerRef.current);
    if (multiplierTimerRef.current) clearTimeout(multiplierTimerRef.current);
    if (giantTimerRef.current) clearTimeout(giantTimerRef.current);
    if (boosterTimerRef.current) clearTimeout(boosterTimerRef.current);
    
    keysPressed.current = {}; // Clear inputs on reset

    playerRef.current = {
      x: CANVAS_WIDTH / 2 - PLAYER_SIZE / 2,
      y: CANVAS_HEIGHT - 150,
      vx: 0,
      vy: 0,
      width: PLAYER_SIZE,
      height: PLAYER_SIZE,
      type: characterType,
      isJumping: false,
      hasShield: false,
      doubleJumpActive: false,
      doubleJumpUsed: false,
      doubleJumpEndTime: 0,
      scoreMultiplierActive: false,
      scoreMultiplierEndTime: 0,
      isGiant: false,
      giantEndTime: 0,
      isBoosting: false,
      boosterEndTime: 0
    };

    platformsRef.current = [
      { x: CANVAS_WIDTH / 2 - PLATFORM_WIDTH / 2, y: CANVAS_HEIGHT - 50, width: PLATFORM_WIDTH, height: PLATFORM_HEIGHT, id: 0 },
      { x: CANVAS_WIDTH / 2 - PLATFORM_WIDTH / 2, y: CANVAS_HEIGHT - 170, width: PLATFORM_WIDTH, height: PLATFORM_HEIGHT, id: 1 },
      { x: CANVAS_WIDTH / 2 - PLATFORM_WIDTH / 2 - 60, y: CANVAS_HEIGHT - 290, width: PLATFORM_WIDTH, height: PLATFORM_HEIGHT, id: 2 },
      { x: CANVAS_WIDTH / 2 - PLATFORM_WIDTH / 2 + 60, y: CANVAS_HEIGHT - 410, width: PLATFORM_WIDTH, height: PLATFORM_HEIGHT, id: 3 },
      { x: CANVAS_WIDTH / 2 - PLATFORM_WIDTH / 2, y: CANVAS_HEIGHT - 530, width: PLATFORM_WIDTH, height: PLATFORM_HEIGHT, id: 4 },
    ];
    
    scoreRef.current = 0;
    particlesRef.current = [];
    ripplesRef.current = [];
    
    // Reset Timing
    lastTimeRef.current = performance.now();
    accumulatorRef.current = 0;

    if (onScoreUpdateRef.current) onScoreUpdateRef.current(0);
  }, [characterType]);

  useEffect(() => {
    resetGame();
  }, [resetTrigger, resetGame]);

  // Jump Action
  const performJump = useCallback(() => {
    const p = playerRef.current;
    if (p.doubleJumpActive && !p.doubleJumpUsed && p.vy > -5 && p.y < CANVAS_HEIGHT - 50 && !p.isBoosting) {
        // Double Jump execution
        p.vy = JUMP_STRENGTH;
        p.doubleJumpUsed = true;
        createParticles(p.x + p.width/2, p.y + p.height, COLORS.doubleJump);
        playSound('doublejump');
    }
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => { 
        keysPressed.current[e.code] = true; 
        if (e.code === 'Space' || e.code === 'ArrowUp') {
            performJump();
        }
    };
    const handleKeyUp = (e: KeyboardEvent) => { keysPressed.current[e.code] = false; };
    
    const handleTouchStart = (e: TouchEvent) => {
      initAudio();

      const touchX = e.touches[0].clientX;
      const touchY = e.touches[0].clientY;
      const rect = canvasRef.current?.getBoundingClientRect();
      
      if (rect && touchY < rect.bottom - 100) { // Avoid button area approx
          performJump();
      }

      if (!rect) return;
      const canvasX = touchX - rect.left;
      if (canvasX < rect.width / 2) {
        keysPressed.current['ArrowLeft'] = true;
        keysPressed.current['ArrowRight'] = false;
      } else {
        keysPressed.current['ArrowRight'] = true;
        keysPressed.current['ArrowLeft'] = false;
      }
    };

    const handleTouchEnd = () => {
      keysPressed.current['ArrowLeft'] = false;
      keysPressed.current['ArrowRight'] = false;
    };
    
    const startAudioContext = () => {
        initAudio();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    const cvs = canvasRef.current;
    if(cvs) {
        cvs.addEventListener('touchstart', handleTouchStart);
        cvs.addEventListener('touchend', handleTouchEnd);
        cvs.addEventListener('mousedown', startAudioContext);
    }

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      if(cvs) {
          cvs.removeEventListener('touchstart', handleTouchStart);
          cvs.removeEventListener('touchend', handleTouchEnd);
          cvs.removeEventListener('mousedown', startAudioContext);
      }
    };
  }, [performJump]);

  useEffect(() => {
    if (gameState !== GameState.PLAYING) {
        playerRef.current.type = characterType;
    }

    lastTimeRef.current = performance.now();
    accumulatorRef.current = 0;
    
    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Clear Canvas
      ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

      // Draw Platforms
      platformsRef.current.forEach(p => {
        ctx.fillStyle = COLORS.platform;
        ctx.beginPath();
        ctx.roundRect(p.x, p.y, p.width, p.height, 5);
        ctx.fill();

        // Draw PowerUps
        if (p.powerUp) {
           const cx = p.x + p.width / 2;
           const cy = p.y - 15;
           const bounce = Math.sin(performance.now() * 0.005) * 3;
           
           ctx.textAlign = 'center';
           ctx.font = '20px sans-serif';
           let icon = '';
           switch(p.powerUp) {
               case PowerUpType.SHIELD: icon = '🛡️'; break;
               case PowerUpType.DOUBLE_JUMP: icon = '🪽'; break;
               case PowerUpType.SCORE_MULTIPLIER: icon = '⭐'; break;
               case PowerUpType.GIANT: icon = '🍄'; break;
               case PowerUpType.BOOSTER: icon = '🚀'; break;
           }
           ctx.fillText(icon, cx, cy + bounce);
        }
      });

      // Draw Ripples
      ripplesRef.current.forEach(r => {
          ctx.strokeStyle = `rgba(255, 255, 255, ${r.life})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(r.x, r.y, r.maxRadius * (1 - r.life), 0, Math.PI * 2);
          ctx.stroke();
      });

      // Draw Particles
      particlesRef.current.forEach(p => {
          ctx.fillStyle = p.color;
          ctx.globalAlpha = p.life;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1.0;
      });

      // Draw Player
      drawCharacter(ctx, playerRef.current);
    };

    const animate = () => {
      const now = performance.now();
      
      if (lastTimeRef.current === 0) {
        lastTimeRef.current = now;
      }
      
      let deltaTime = now - lastTimeRef.current;
      lastTimeRef.current = now;

      if (deltaTime > MAX_DELTA_TIME) {
          deltaTime = MAX_DELTA_TIME;
      }

      if (gameState === GameState.PLAYING) {
        accumulatorRef.current += deltaTime;

        let steps = 0;
        while (accumulatorRef.current >= FIXED_TIMESTEP) {
          updatePhysics();
          frameCountRef.current++; 
          accumulatorRef.current -= FIXED_TIMESTEP;
          
          steps++;
          if (steps > 240) { 
             accumulatorRef.current = 0;
             break;
          }
        }
      }
      
      draw();
      requestRef.current = requestAnimationFrame(animate);
    };

    requestRef.current = requestAnimationFrame(animate);

    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [gameState, characterType]);

  const createParticles = (x: number, y: number, color: string) => {
    for (let i = 0; i < 6; i++) {
      particlesRef.current.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 6,
        vy: (Math.random() - 0.5) * 6,
        life: 1.0,
        color
      });
    }
  };

  const createRipple = (x: number, y: number) => {
    ripplesRef.current.push({
      x,
      y,
      life: 1.0,
      maxRadius: 30
    });
  };

  const createPowerUpVisuals = (x: number, y: number, type: PowerUpType) => {
    switch (type) {
      case PowerUpType.SHIELD:
        // Radial burst
        for (let i = 0; i < 24; i++) {
          const angle = (Math.PI * 2 * i) / 24;
          const speed = 3 + Math.random() * 2;
          particlesRef.current.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 0.8,
            color: COLORS.shield
          });
        }
        break;
      case PowerUpType.DOUBLE_JUMP:
        // Vertical/Side wings burst
        for (let i = 0; i < 20; i++) {
           particlesRef.current.push({
            x,
            y,
            vx: (Math.random() - 0.5) * 10,
            vy: -Math.random() * 8, 
            life: 0.8,
            color: COLORS.doubleJump
          });
        }
        break;
      case PowerUpType.SCORE_MULTIPLIER:
        // Fountain of gold
        for (let i = 0; i < 20; i++) {
           particlesRef.current.push({
            x,
            y,
            vx: (Math.random() - 0.5) * 6,
            vy: -Math.random() * 10,
            life: 1.0,
            color: COLORS.multiplier
          });
        }
        break;
      case PowerUpType.GIANT:
        // Explosive growth particles
        for (let i = 0; i < 30; i++) {
           particlesRef.current.push({
            x,
            y,
            vx: (Math.random() - 0.5) * 15,
            vy: (Math.random() - 0.5) * 15,
            life: 1.0,
            color: COLORS.giant
          });
        }
        break;
      case PowerUpType.BOOSTER:
        // Downward thrust explosion
        for (let i = 0; i < 30; i++) {
           particlesRef.current.push({
            x,
            y: y + 20, 
            vx: (Math.random() - 0.5) * 12,
            vy: Math.random() * 12,
            life: 0.8,
            color: Math.random() > 0.5 ? COLORS.booster : '#FBBF24'
          });
        }
        break;
    }
  };

  const activatePowerUp = (type: PowerUpType) => {
      const p = playerRef.current;
      const now = performance.now();
      
      createPowerUpVisuals(p.x + p.width / 2, p.y + p.height / 2, type);

      if (type === PowerUpType.SHIELD) {
          playSound('collect_shield');
          p.hasShield = true;
      } else if (type === PowerUpType.DOUBLE_JUMP) {
          playSound('collect_wings');
          p.doubleJumpActive = true;
          p.doubleJumpEndTime = now + POWERUP_DURATION;
          if (doubleJumpTimerRef.current) clearTimeout(doubleJumpTimerRef.current);
          doubleJumpTimerRef.current = window.setTimeout(() => {
              playerRef.current.doubleJumpActive = false;
          }, POWERUP_DURATION);
      } else if (type === PowerUpType.SCORE_MULTIPLIER) {
          playSound('collect_star');
          p.scoreMultiplierActive = true;
          p.scoreMultiplierEndTime = now + POWERUP_DURATION;
          if (multiplierTimerRef.current) clearTimeout(multiplierTimerRef.current);
          multiplierTimerRef.current = window.setTimeout(() => {
              playerRef.current.scoreMultiplierActive = false;
          }, POWERUP_DURATION);
      } else if (type === PowerUpType.GIANT) {
          playSound('collect_mushroom');
          if (p.isGiant) return;
          p.isGiant = true;
          p.giantEndTime = now + POWERUP_DURATION;

          const oldW = p.width;
          const oldH = p.height;
          p.width = PLAYER_SIZE * 2.0; 
          p.height = PLAYER_SIZE * 2.0;
          p.y -= (p.height - oldH); 
          p.x -= (p.width - oldW) / 2;

          if (giantTimerRef.current) clearTimeout(giantTimerRef.current);
          giantTimerRef.current = window.setTimeout(() => {
             const curr = playerRef.current;
             curr.isGiant = false;
             const shrinkAmount = curr.height - PLAYER_SIZE;
             curr.y += shrinkAmount; 
             curr.x += (curr.width - PLAYER_SIZE) / 2;
             curr.width = PLAYER_SIZE;
             curr.height = PLAYER_SIZE;
          }, POWERUP_DURATION);
      } else if (type === PowerUpType.BOOSTER) {
          playSound('collect_rocket');
          p.isBoosting = true;
          p.boosterEndTime = now + 3000;
          
          if (boosterTimerRef.current) clearTimeout(boosterTimerRef.current);
          boosterTimerRef.current = window.setTimeout(() => {
             playerRef.current.isBoosting = false;
          }, 3000); 
      }
  };

  const updatePhysics = () => {
    const player = playerRef.current;
    const platforms = platformsRef.current;
    const currentScore = scoreRef.current;

    // Moving Platforms
    platforms.forEach(p => {
      if (p.isMoving && p.moveSpeed && p.initialX !== undefined && p.moveRange !== undefined) {
        p.x += p.moveSpeed;
        if (p.x > p.initialX + p.moveRange || p.x < p.initialX - p.moveRange) p.moveSpeed = -p.moveSpeed;
        if (p.x < 0) { p.x = 0; p.moveSpeed = Math.abs(p.moveSpeed); }
        if (p.x + p.width > CANVAS_WIDTH) { p.x = CANVAS_WIDTH - p.width; p.moveSpeed = -Math.abs(p.moveSpeed); }
      }
    });

    // Player Movement
    if (keysPressed.current['ArrowLeft'] || keysPressed.current['KeyA']) player.vx -= 1;
    if (keysPressed.current['ArrowRight'] || keysPressed.current['KeyD']) player.vx += 1;

    player.vx *= FRICTION;
    player.x += player.vx;
    
    if (player.x < 0) {
        player.x = 0;
        player.vx = 0;
    }
    if (player.x + player.width > CANVAS_WIDTH) {
        player.x = CANVAS_WIDTH - player.width;
        player.vx = 0;
    }

    // Physics Update
    if (player.isBoosting) {
        player.vy = -12; 
        // Booster particles
        if (Math.random() > 0.5) {
            particlesRef.current.push({
                x: player.x + player.width / 2 + (Math.random() - 0.5) * 10,
                y: player.y + player.height,
                vx: (Math.random() - 0.5) * 2,
                vy: Math.random() * 5 + 2,
                life: 0.5,
                color: '#EF4444' 
            });
            particlesRef.current.push({
                x: player.x + player.width / 2 + (Math.random() - 0.5) * 6,
                y: player.y + player.height,
                vx: (Math.random() - 0.5) * 1,
                vy: Math.random() * 5 + 2,
                life: 0.3,
                color: '#FBBF24' 
            });
        }
    } else {
        player.vy += GRAVITY;
    }
    
    player.y += player.vy;

    // Collision with Platforms
    if (player.vy > 0 && !player.isBoosting) {
      platforms.forEach(plat => {
        const playerLeft = player.x + 5;
        const playerRight = player.x + player.width - 5;
        const platLeft = plat.x;
        const platRight = plat.x + plat.width;

        // Platform collision
        if (
          playerRight > platLeft && 
          playerLeft < platRight &&
          player.y + player.height >= plat.y &&
          player.y + player.height <= plat.y + 20 
        ) {
          player.vy = JUMP_STRENGTH;
          player.y = plat.y - player.height;
          player.vx *= 0.5; 
          player.doubleJumpUsed = false;
          
          playSound('jump');
          
          const centerX = player.x + player.width / 2;
          const bottomY = player.y + player.height;
          createRipple(centerX, bottomY);
          
          for(let i=0; i<4; i++) {
              particlesRef.current.push({
                  x: centerX + (Math.random() - 0.5) * player.width,
                  y: bottomY,
                  vx: (Math.random() - 0.5) * 4,
                  vy: -Math.random() * 2,
                  life: 0.8,
                  color: '#CBD5E1'
              });
          }
        }

        // PowerUp Collection
        if (plat.powerUp) {
            const puX = plat.x + plat.width / 2;
            const puY = plat.y - POWERUP_SIZE;
            const dist = Math.hypot((player.x + player.width/2) - puX, (player.y + player.height/2) - puY);
            
            if (dist < player.width) { 
                activatePowerUp(plat.powerUp);
                plat.powerUp = undefined; 
                createParticles(puX, puY, COLORS.yellowBody);
            }
        }
      });
    }

    // Scrolling
    if (player.y < CANVAS_HEIGHT / 2) {
      const diff = CANVAS_HEIGHT / 2 - player.y;
      player.y = CANVAS_HEIGHT / 2;
      platforms.forEach(p => p.y += diff);
      ripplesRef.current.forEach(r => r.y += diff);
      particlesRef.current.forEach(p => p.y += diff);
      
      const multiplier = player.scoreMultiplierActive ? 2 : 1;
      scoreRef.current += Math.floor(diff * multiplier);
      
      if (onScoreUpdateRef.current) onScoreUpdateRef.current(scoreRef.current);

      platformsRef.current = platforms.filter(p => p.y < CANVAS_HEIGHT);
      
      const lastPlat = platformsRef.current[platformsRef.current.length - 1];
      if (lastPlat && lastPlat.y > 70) { 
        // Generation Logic
        const gapY = Math.random() * 50 + 60;
        const y = lastPlat.y - gapY;
        
        let newWidth = PLATFORM_WIDTH;
        if (currentScore > 500) {
           const shrinkFactor = Math.min((currentScore - 500) / 5000, 0.5);
           newWidth = Math.max(PLATFORM_WIDTH * (1 - shrinkFactor), 45);
        }

        const minX = Math.max(0, lastPlat.x - 200);
        const maxX = Math.min(CANVAS_WIDTH - newWidth, lastPlat.x + 200);
        let x = Math.max(0, Math.min(Math.random() * (maxX - minX) + minX, CANVAS_WIDTH - newWidth));

        // Moving Platform Chance
        let isMoving = false;
        let moveSpeed = 0;
        let moveRange = 0;
        let initialX = x;

        if (currentScore > 1500) {
             const chance = currentScore > 3000 ? 0.6 : 0.3;
             if (Math.random() < chance) {
                 isMoving = true;
                 const baseSpeed = currentScore > 3000 ? 2.5 : 1.5;
                 moveSpeed = (Math.random() > 0.5 ? 1 : -1) * baseSpeed;
                 moveRange = Math.random() * 50 + 50;
                 if (initialX - moveRange < 0) initialX = moveRange;
                 if (initialX + moveRange + newWidth > CANVAS_WIDTH) initialX = CANVAS_WIDTH - newWidth - moveRange;
                 x = initialX;
             }
        }

        // PowerUp Spawn
        let powerUp: PowerUpType | undefined;
        if (Math.random() < POWERUP_SPAWN_CHANCE) {
            const rand = Math.random();
            if (rand < 0.20) powerUp = PowerUpType.SHIELD;
            else if (rand < 0.40) powerUp = PowerUpType.DOUBLE_JUMP;
            else if (rand < 0.60) powerUp = PowerUpType.SCORE_MULTIPLIER;
            else if (rand < 0.80) powerUp = PowerUpType.GIANT;
            else powerUp = PowerUpType.BOOSTER;
        }

        platformsRef.current.push({ 
            x, y, width: newWidth, height: PLATFORM_HEIGHT, id: Math.random(),
            isMoving, moveSpeed, moveRange, initialX, powerUp
        });
      }
    }

    if (player.y > CANVAS_HEIGHT) {
       if (player.hasShield) {
           player.hasShield = false;
           player.vy = JUMP_STRENGTH * 1.5; 
           playSound('shield');
           createParticles(player.x + player.width/2, player.y, COLORS.shield);
       } else {
           playSound('die');
           if (onGameOverRef.current) onGameOverRef.current();
       }
    }

    particlesRef.current.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.life -= 0.05;
    });
    particlesRef.current = particlesRef.current.filter(p => p.life > 0);

    ripplesRef.current.forEach(r => {
        r.life -= 0.05;
    });
    ripplesRef.current = ripplesRef.current.filter(r => r.life > 0);
  };

  return (
    <div className="relative group outline-none" style={{ width: '100%', height: '100%', maxWidth: '100%', touchAction: 'none' }}>
      {/* Canvas Logic Container */}
      <canvas 
        ref={canvasRef} 
        width={CANVAS_WIDTH} 
        height={CANVAS_HEIGHT}
        className="rounded-lg shadow-2xl bg-opacity-90 backdrop-blur-sm block w-full h-full object-contain bg-slate-800"
        style={{
          background: 'radial-gradient(circle at center, #1e293b 0%, #0f172a 100%)',
          touchAction: 'none'
        }}
      />
      
      {/* PowerUp HUD */}
      {gameState === GameState.PLAYING && (
          <div className="absolute top-2 left-0 right-0 flex justify-center gap-2 pointer-events-none">
              {playerRef.current.hasShield && <span className="text-2xl animate-pulse" title="Shield Active">🛡️</span>}
              {playerRef.current.doubleJumpActive && <span className="text-2xl animate-bounce" title="Double Jump Active">🪽</span>}
              {playerRef.current.scoreMultiplierActive && <span className="text-2xl text-yellow-400 font-bold animate-pulse" title="2x Points">x2</span>}
              {playerRef.current.isGiant && <span className="text-2xl animate-pulse" title="Giant Active">🍄</span>}
              {playerRef.current.isBoosting && <span className="text-2xl animate-bounce" title="Boosting!">🚀</span>}
          </div>
      )}
      
      {gameState === GameState.PLAYING && (
        <>
          {/* Left Button - Fixed position relative to viewport or safely absolute */}
          <button
            className="fixed bottom-6 left-6 w-20 h-20 bg-white/20 hover:bg-white/30 active:bg-white/40 active:scale-95 backdrop-blur-md border border-white/30 rounded-full flex items-center justify-center transition-all z-50 touch-none select-none shadow-lg"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              keysPressed.current['ArrowLeft'] = true;
            }}
            onPointerUp={(e) => {
              e.preventDefault();
              e.stopPropagation();
              keysPressed.current['ArrowLeft'] = false;
            }}
            onPointerLeave={() => {
              keysPressed.current['ArrowLeft'] = false;
            }}
            onContextMenu={(e) => e.preventDefault()}
            aria-label="Move Left"
          >
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor" className="w-10 h-10 text-white">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
            </svg>
          </button>

          {/* Right Button */}
          <button
            className="fixed bottom-6 right-6 w-20 h-20 bg-white/20 hover:bg-white/30 active:bg-white/40 active:scale-95 backdrop-blur-md border border-white/30 rounded-full flex items-center justify-center transition-all z-50 touch-none select-none shadow-lg"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              keysPressed.current['ArrowRight'] = true;
            }}
            onPointerUp={(e) => {
              e.preventDefault();
              e.stopPropagation();
              keysPressed.current['ArrowRight'] = false;
            }}
            onPointerLeave={() => {
              keysPressed.current['ArrowRight'] = false;
            }}
            onContextMenu={(e) => e.preventDefault()}
            aria-label="Move Right"
          >
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor" className="w-10 h-10 text-white">
              <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
            </svg>
          </button>
        </>
      )}
    </div>
  );
};
