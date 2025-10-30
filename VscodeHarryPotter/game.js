/*
  Wingardium Leviosa (feather only)
*/

(() => {
  // DOM references
  const game = document.getElementById('game');
  const canvas = document.getElementById('fx');
  const ctx = canvas.getContext('2d');
  const featherEl = document.getElementById('feather');
  const hud = document.getElementById('hud');
  const fullscreenBtn = document.getElementById('fullscreenBtn');
  const helpEl = document.getElementById('help');

  // Physics/config (tweak-friendly)
  const world = {
    gravity: 650,
    thrust: 780,
    dropBoost: 420,
    maxFallSpeed: 500,
    maxRiseSpeed: -640,
    dragY: 0.0012,
    xPadding: 40,
    dragX: 0.0008,
    swayAmpMin: 3,
    swayAmpMax: 10,
    swayFreqBase: 1.0,
    swayFreqMax: 2.0,
    swayXMin: 100,
    swayXMax: 240,
    swayDropMult: 2.0,       // multiplier for horizontal sway amplitude when falling
    swayPosK: 4.2,
    swayPosD: 4.8,
    followPosK: 12.0,
    followPosD: 8.0,
    emitRate: 140,
    topMargin: 60,
    floorPadding: 290,
    spriteSkew: 2.5,
    spriteScaleY: 0.06,
    spriteFreq: 2.0,
    // Tilt and arc tuning
    horizTiltK: 0.12,        // deg per px/s of horizontal speed (lean with travel)
    horizTiltClamp: 20,      // max additional lean in degrees
    tiltMoveThreshold: 6,    // speed threshold to begin levitation tilt
    horizTiltLevitateMult: 1.8, // extra tilt while levitating and moving
    glideLiftK: 2.1,         // base lift factor when falling to create arc
    glidePow: 1.3,           // power for |vx| in glide lift
    glideShapeScale: 1.0,    // scales the sway-phase shaping of glide
    arcPushK: 60,            // extra lateral push in sway direction when falling
  };

  // State
  let viewW=0, viewH=0, lastT=0, timeSec=0;
  let pointerActive=false, pointerX=0, pointerY=0, cursorHidden=false;
  let swayOrigin=0; // moving center for sway to avoid hard centering
  let featherY=0, velocityY=0, featherDX=0, velocityX=0, angleDeg=0, angleVel=0;
  let lifting=false, dropping=false, swayPhase=0, emitAccumulator=0;
  const particles=[];

  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const lerp=(a,b,t)=>a+(b-a)*t;
  const signNZ=v=>v===0?0:(v>0?1:-1);

  function resize(){ viewW=game.clientWidth; viewH=game.clientHeight; canvas.width=viewW; canvas.height=viewH; const b=getYBounds(); featherY=clamp(featherY||viewH*0.55,b.min,b.max); }
  function getYBounds(){ const featherH=featherEl.getBoundingClientRect().height||80; const top=world.topMargin+featherH*0.5; const bottom=viewH-world.floorPadding-featherH*0.5; return {min:top, max:bottom}; }
  function getXBounds(){ const rect=featherEl.getBoundingClientRect(); const halfW=(rect.width||80)*0.5; const maxOffset=(viewW*0.5)-world.xPadding-halfW; return {min:-maxOffset, max:maxOffset}; }
  function setLifting(on){ lifting=!!on; featherEl.classList.toggle('lifting', lifting); }

  // Input
  window.addEventListener('keydown',(e)=>{ if(e.code==='Space'||e.code==='KeyW'){ e.preventDefault(); setLifting(true);} else if(e.code==='KeyS'){ dropping=true; } else if(e.code==='KeyF'){ toggleFullscreen(); } else if(e.code==='KeyC'){ cursorHidden=!cursorHidden; game.classList.toggle('hide-cursor', cursorHidden);} },{passive:false});
  window.addEventListener('keyup',(e)=>{ if(e.code==='Space'||e.code==='KeyW'){ setLifting(false);} else if(e.code==='KeyS'){ dropping=false; } });
  function updatePointerFromEvent(e){ const r=game.getBoundingClientRect(); pointerX=e.clientX-r.left; pointerY=e.clientY-r.top; }
  function isHudTarget(node){ return hud && (node===hud || hud.contains(node)); }
  const pressStart=(e)=>{ if(isHudTarget(e.target)) return; updatePointerFromEvent(e); pointerActive=true; setLifting(true); try{ game.setPointerCapture(e.pointerId);}catch{} };
  const pressEnd=()=>{ pointerActive=false; setLifting(false); };
  window.addEventListener('pointerdown',pressStart); window.addEventListener('pointerup',pressEnd); window.addEventListener('pointercancel',pressEnd); window.addEventListener('pointermove',(e)=>{ if(pointerActive) updatePointerFromEvent(e); }); game.style.touchAction='none';

  // Fullscreen
  function isFullscreen(){ return document.fullscreenElement===game || document.fullscreenElement===document.documentElement; }
  async function toggleFullscreen(){ try{ if(!isFullscreen()){ await (game.requestFullscreen?game.requestFullscreen():document.documentElement.requestFullscreen()); fullscreenBtn.textContent='Exit Fullscreen'; } else { await document.exitFullscreen(); fullscreenBtn.textContent='Fullscreen'; } }catch{} }
  fullscreenBtn?.addEventListener('click', toggleFullscreen);

  // Loop
  function frame(t){ if(!lastT) lastT=t; const dt=Math.min(0.033,(t-lastT)/1000); lastT=t; timeSec+=dt; stepFeather(dt); drawFeather(); requestAnimationFrame(frame); }

  function stepFeather(dt){
    const bounds=getYBounds(), xBounds=getXBounds();
    let ay=world.gravity; if(lifting && !pointerActive) ay-=world.thrust; if(dropping) ay+=world.dropBoost; ay-=world.dragY*velocityY*Math.abs(velocityY);
    const fallingNow = velocityY>10;
    if(!lifting && fallingNow){
      const shape = Math.abs(Math.cos(swayPhase)) * (world.glideShapeScale||1);
      const vxMag = Math.abs(velocityX);
      const pow = (world.glidePow||1);
      ay -= (world.glideLiftK||0) * Math.pow(vxMag, pow) * shape;
    }
    if(lifting && pointerActive){ const dy=pointerY-featherY; ay += world.followPosK*dy - world.followPosD*velocityY; }
    velocityY += ay*dt; velocityY = clamp(velocityY, world.maxRiseSpeed, world.maxFallSpeed);
    featherY += velocityY*dt; if(featherY<bounds.min){ featherY=bounds.min; if(velocityY<0) velocityY=0; } if(featherY>bounds.max){ featherY=bounds.max; if(velocityY>0) velocityY=0; }
    const onGround = (featherY>=bounds.max-0.01) && (velocityY===0);
    const falling=velocityY>10; const speedNorm=clamp(Math.abs(velocityY)/420,0,1); const swayAmp=falling?lerp(world.swayAmpMin,world.swayAmpMax,speedNorm):0; const swayFreq=lerp(world.swayFreqBase,world.swayFreqMax,speedNorm); swayPhase+=2*Math.PI*swayFreq*dt; const swaySin=Math.sin(swayPhase);
    // Update sway origin to follow current offset, with mild decay toward center
    if(falling){ const originFollow=2.0, originDecay=0.1; swayOrigin += (featherDX - swayOrigin)*originFollow*dt; swayOrigin -= swayOrigin*originDecay*dt; } else { swayOrigin = featherDX; }
    let ax=0; if(!onGround){ if(lifting && pointerActive){ const xAbs=(viewW*0.5)+featherDX; const dx=pointerX-xAbs; const axToPointer=world.followPosK*dx - world.followPosD*velocityX; const axDrag=world.dragX*velocityX*Math.abs(velocityX)*signNZ(velocityX); ax = axToPointer - axDrag; } else { const xAmp=falling?lerp(world.swayXMin,world.swayXMax,speedNorm)*(world.swayDropMult||1.6):0; const xTarget=swayOrigin + xAmp*swaySin; const axToTarget=falling?(world.swayPosK*(xTarget-featherDX) - world.swayPosD*velocityX):0; const axDrag=world.dragX*velocityX*Math.abs(velocityX)*signNZ(velocityX); const arcPush=(!lifting && falling)?((world.arcPushK||0)*swaySin*(0.5+speedNorm)):0; ax=axToTarget-axDrag+arcPush; } }
    if(onGround){ velocityX=0; } else { velocityX+=ax*dt; }
    featherDX+=velocityX*dt; if(featherDX<xBounds.min){ featherDX=xBounds.min; if(velocityX<0) velocityX*=-0.25;} if(featherDX>xBounds.max){ featherDX=xBounds.max; if(velocityX>0) velocityX*=-0.25; }
    const bias = lerp(-16,14,clamp((velocityY+300)/1200,0,1));
    const hK=(world.horizTiltK||0.03), hClamp=(world.horizTiltClamp||14);
    const baseTiltHoriz = clamp(velocityX*hK, -hClamp, hClamp);
    const moveSpeed = Math.hypot(velocityX, velocityY);
    const tiltHoriz = lifting ? (moveSpeed>(world.tiltMoveThreshold||6) ? clamp(baseTiltHoriz*(world.horizTiltLevitateMult||1.8), -hClamp, hClamp) : 0) : baseTiltHoriz;
    const targetAngle = onGround ? 0 : (falling ? (bias + swaySin*swayAmp + tiltHoriz) : (bias + tiltHoriz));
    const angleErr=targetAngle-angleDeg; const angAcc=8*angleErr - 4.5*angleVel; angleVel+=angAcc*dt; angleDeg+=angleVel*dt;
    const animPhase=2*Math.PI*(world.spriteFreq||0)*timeSec; const skewDeg=lifting?(world.spriteSkew||0)*Math.sin(animPhase):0; const scaleY=lifting?1+(world.spriteScaleY||0)*Math.sin(animPhase+1.2):1;
    featherEl.style.transform=`translate(-50%, -50%) translateX(${featherDX.toFixed(2)}px) rotate(${angleDeg.toFixed(2)}deg) skewX(${skewDeg.toFixed(2)}deg) scaleY(${scaleY.toFixed(3)})`;
    featherEl.style.top=`${featherY.toFixed(2)}px`;
    if(lifting){ emitAccumulator+=world.emitRate*dt; const count=Math.floor(emitAccumulator); if(count>0) emitAccumulator-=count; for(let i=0;i<count;i++) emitFeatherParticle(); } else { emitAccumulator=0; }
    for(let i=particles.length-1;i>=0;i--){ const p=particles[i]; p.life+=dt; if(p.life>=p.max){ particles.splice(i,1); continue; } p.vx += Math.sin((p.life+p.seed)*8)*6*dt; p.vy -= 10*dt; p.x+=p.vx*dt; p.y+=p.vy*dt; }
  }
  function emitFeatherParticle(){ const rect=featherEl.getBoundingClientRect(); const x=rect.left+rect.width*0.4+(Math.random()-0.5)*rect.width*0.3; const y=rect.top+rect.height*0.75+(Math.random()*rect.height*0.15); const r=game.getBoundingClientRect(); const localX=x-r.left, localY=y-r.top; const speed=40+Math.random()*60; const angle=Math.PI*(0.9+Math.random()*0.2); const hue=190+Math.random()*40; particles.push({ x:localX,y:localY,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life:0,max:0.7+Math.random()*0.6,size:1.2+Math.random()*2.2,h:hue,seed:Math.random()*10 }); }
  function drawFeather(){ ctx.clearRect(0,0,canvas.width,canvas.height); ctx.globalCompositeOperation='lighter'; for(const p of particles){ const t=p.life/p.max, a=(1-t)*0.9, r=p.size*(1+t*0.6); const g=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,r); g.addColorStop(0,`hsla(${p.h} 90% 70% / ${a})`); g.addColorStop(0.6,`hsla(${p.h} 90% 60% / ${a*0.6})`); g.addColorStop(1,'hsla(0 0% 100% / 0)'); ctx.fillStyle=g; ctx.beginPath(); ctx.arc(p.x,p.y,r,0,Math.PI*2); ctx.fill(); } ctx.globalCompositeOperation='source-over'; }

  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState!=='visible'){ lastT=0; setLifting(false); dropping=false; }});
  window.addEventListener('resize', resize);
  resize(); featherY=viewH*0.55; helpEl && (helpEl.textContent='Hold Click or Space/W to levitate - S to drop - F fullscreen'); requestAnimationFrame(frame);
})();



