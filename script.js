const fileInput = document.getElementById('fileInput');
const pitchSlider = document.getElementById('pitchSlider');
const pitchVal = document.getElementById('pitchVal');
const pitchMode = document.getElementById('pitchMode');
const fftSizeSelect = document.getElementById('fftSize');
const smoothingSlider = document.getElementById('smoothing');
const smoothVal = document.getElementById('smoothVal');
const spectroToggle = document.getElementById('spectroToggle');
const spectrumCanvas = document.getElementById('spectrumCanvas');
const spectrogramCanvas = document.getElementById('spectrogramCanvas');
const playBtn = document.getElementById('playBtn');
const pauseBtn = document.getElementById('pauseBtn');
const stopBtn = document.getElementById('stopBtn');
const status = document.getElementById('status');
const eqHeader = document.getElementById('eqHeader');
const eqContent = document.getElementById('eqContent');
const filterTypeSelect = document.getElementById('filterType');
const eqFreqSlider = document.getElementById('eqFreq');
const eqFreqVal = document.getElementById('eqFreqVal');
const eqGainSlider = document.getElementById('eqGain');
const eqGainVal = document.getElementById('eqGainVal');
const eqQSlider = document.getElementById('eqQ');
const eqQVal = document.getElementById('eqQVal');

let audioCtx = null;
let sourceNode = null;
let analyser = null;
let eqNode = null;
let mediaElement = null;
let isPlaying = false;
let animationFrameId = null;
let spectroCtx = null;
let currentSpectroX = 0;

eqHeader && eqHeader.addEventListener("click", () => {
  eqContent.classList.toggle("expanded");
});

function ensureAudioContext(){
  if(!audioCtx){
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = audioCtx.createAnalyser();
    eqNode = audioCtx.createBiquadFilter();
    analyser.fftSize = parseInt(fftSizeSelect.value,10) || 1024;
    analyser.smoothingTimeConstant = parseFloat(smoothingSlider.value) || 0.8;
    spectroCtx = spectrogramCanvas.getContext('2d');
    spectroCtx.imageSmoothingEnabled = false;
    fitCanvases();
    updateEqParameters(); // initial params
  }
  if(audioCtx.state === 'suspended') audioCtx.resume();
}

function fitCanvases(){
  const parentWidth = Math.max(300, spectrumCanvas.parentElement.clientWidth || 600);
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const width = Math.floor(parentWidth * dpr);
  const specH = Math.max(120, Math.floor(width * 0.3));
  const spectroH = Math.max(80, Math.floor(width * 0.18));
  spectrumCanvas.width = width;
  spectrumCanvas.height = specH;
  spectrogramCanvas.width = width;
  spectrogramCanvas.height = spectroH;
  spectrumCanvas.style.width = parentWidth + 'px';
  spectrumCanvas.style.height = (specH / dpr) + 'px';
  spectrogramCanvas.style.width = parentWidth + 'px';
  spectrogramCanvas.style.height = (spectroH / dpr) + 'px';
}

// Rebuild or update connections depending on current filter type
function buildGraph(){
  if(!sourceNode) return;
  try{ sourceNode.disconnect(); }catch(e){}
  try{ eqNode.disconnect(); }catch(e){}
  try{ analyser.disconnect(); }catch(e){}

  const type = filterTypeSelect.value;
  if(type === 'none'){
    sourceNode.connect(analyser);
  } else {
    sourceNode.connect(eqNode);
    eqNode.connect(analyser);
  }

  analyser.connect(audioCtx.destination);
  // ensure pitch value is applied
  applyPitch(Math.pow(2, parseFloat(pitchSlider.value || 0)/12));
  status.textContent = 'Estado: listo';
}

// Update eq node params and reconnect if needed
function updateEqParameters(){
  if(!eqNode) return;

  const type = filterTypeSelect.value;

  if(type === 'none'){
    eqNode.type = 'allpass';
    eqFreqVal.textContent = Math.round(eqFreqSlider.value);
    eqGainVal.textContent = parseFloat(eqGainSlider.value).toFixed(1);
    eqQVal.textContent = parseFloat(eqQSlider.value).toFixed(1);
    eqGainSlider.disabled = true;
    eqQSlider.disabled = true;
    // reconnect graph so source -> analyser directly
    if(sourceNode) buildGraph();
    return;
  }

  eqNode.type = type;
  eqNode.frequency.value = parseFloat(eqFreqSlider.value);
  eqNode.gain.value = parseFloat(eqGainSlider.value);
  eqNode.Q.value = parseFloat(eqQSlider.value);

  eqFreqVal.textContent = Math.round(eqNode.frequency.value);
  eqGainVal.textContent = eqNode.gain.value.toFixed(1);
  eqQVal.textContent = eqNode.Q.value.toFixed(1);

  const isGainNeeded = type.includes('shelf') || type === 'peaking';
  const isQNeeded = type === 'peaking' || type === 'notch' || type === 'bandpass';
  eqGainSlider.disabled = !isGainNeeded;
  eqQSlider.disabled = !isQNeeded;

  // reconnect graph so source -> eq -> analyser
  if(sourceNode) buildGraph();
}

function drawVisualization(){
  if(!analyser) return;
  const spectrumCtx = spectrumCanvas.getContext('2d');
  const bufferLength = analyser.frequencyBinCount;
  const dataArray = new Uint8Array(bufferLength);
  analyser.getByteFrequencyData(dataArray);

  spectrumCtx.fillStyle = '#010409';
  spectrumCtx.fillRect(0,0,spectrumCanvas.width,spectrumCanvas.height);

  const barWidth = Math.max(1, Math.floor((spectrumCanvas.width / bufferLength) * 1.6));
  let x = 0;

  for(let i=0;i<bufferLength;i++){
    const barHeight = dataArray[i];
    const hue = 240 - Math.floor((i / bufferLength) * 240);
    spectrumCtx.fillStyle = `hsl(${hue},80%,${40 + (barHeight/255)*30}%)`;
    spectrumCtx.fillRect(x, spectrumCanvas.height - barHeight, barWidth, barHeight);
    x += barWidth + 1;
  }

  if(spectroToggle.checked) drawSpectrogramLine(dataArray, bufferLength);

  if(isPlaying) animationFrameId = requestAnimationFrame(drawVisualization);
}

function drawSpectrogramLine(dataArray, bufferLength){
  if(!spectroCtx) return;
  const width = spectrogramCanvas.width;
  const height = spectrogramCanvas.height;

  if(currentSpectroX >= width){
    const imageData = spectroCtx.getImageData(1,0,width-1,height);
    spectroCtx.putImageData(imageData,0,0);
    currentSpectroX = width - 1;
  }

  for(let i=0;i<bufferLength;i++){
    const y = height - Math.floor((i / bufferLength) * height);
    const amplitude = dataArray[i];
    const brightness = amplitude / 255;
    spectroCtx.fillStyle = `rgba(${Math.round(255*brightness)},${Math.round(120*brightness)},${Math.round(60*brightness)},${Math.max(0.06,brightness)})`;
    spectroCtx.fillRect(currentSpectroX, y, 1, 1);
  }

  currentSpectroX++;
}

fileInput.addEventListener('change',(e)=>{
  const file = e.target.files && e.target.files[0];
  if(!file) return;

  if(mediaElement){
    try{ mediaElement.pause(); }catch(e){}
    try{ mediaElement.remove(); }catch(e){}
    mediaElement = null;
    sourceNode = null;
  }

  mediaElement = new Audio(URL.createObjectURL(file));
  mediaElement.crossOrigin = 'anonymous';
  mediaElement.loop = false;
  ensureAudioContext();

  try{
    sourceNode = audioCtx.createMediaElementSource(mediaElement);
  }catch(err){
    sourceNode = null;
    status.textContent = 'Error: no se pudo crear la fuente de audio';
    return;
  }

  // connect graph with current filter settings
  buildGraph();

  playBtn.disabled = false;
  pauseBtn.disabled = true;
  stopBtn.disabled = true;
  status.textContent = `Estado: audio cargado (${file.name})`;
});

playBtn.addEventListener('click',async()=>{
  if(!mediaElement) return;
  ensureAudioContext();

  try{
    // resume audio context (user gesture) and play media
    if(audioCtx.state === 'suspended') await audioCtx.resume();
    await mediaElement.play();
    isPlaying = true;
    playBtn.disabled = true;
    pauseBtn.disabled = false;
    stopBtn.disabled = false;
    status.textContent = 'Estado: reproduciendo';
    cancelAnimationFrame(animationFrameId);
    drawVisualization();
  }catch(e){
    console.error(e);
    status.textContent = 'Error al reproducir (revisa la consola)';
  }
});

pauseBtn.addEventListener('click',()=>{
  if(!mediaElement) return;
  mediaElement.pause();
  isPlaying = false;
  playBtn.disabled = false;
  pauseBtn.disabled = true;
  status.textContent = 'Estado: pausado';
  cancelAnimationFrame(animationFrameId);
});

stopBtn.addEventListener('click',()=>{
  if(!mediaElement) return;
  mediaElement.pause();
  mediaElement.currentTime = 0;
  isPlaying = false;
  playBtn.disabled = false;
  pauseBtn.disabled = true;
  stopBtn.disabled = true;
  status.textContent = 'Estado: detenido';
  cancelAnimationFrame(animationFrameId);
});

pitchSlider.addEventListener('input',(e)=>{
  const value = parseFloat(e.target.value);
  pitchVal.textContent = value.toFixed(1);
  applyPitch(Math.pow(2, value / 12));
});

function applyPitch(ratio){
  if(mediaElement){
    mediaElement.playbackRate = ratio;
  }
}

// If user changes pitch mode (we only have playback in this version), rebuild graph to reflect mode
pitchMode.addEventListener('change',()=>{
  if(!mediaElement) return;
  const wasPlaying = isPlaying;
  if(wasPlaying) pauseBtn.click();
  buildGraph();
  if(wasPlaying) playBtn.click();
});

// wire EQ controls so UI & audio stay in sync
filterTypeSelect.addEventListener('change', ()=>{
  updateEqParameters();
});
eqFreqSlider.addEventListener('input', ()=>{
  updateEqParameters();
});
eqGainSlider.addEventListener('input', ()=>{
  updateEqParameters();
});
eqQSlider.addEventListener('input', ()=>{
  updateEqParameters();
});

// fft & smoothing controls
fftSizeSelect.addEventListener('change', ()=>{ if(analyser) analyser.fftSize = parseInt(fftSizeSelect.value,10); });
smoothingSlider.addEventListener('input', (e)=>{ const v = parseFloat(e.target.value); smoothVal.textContent = v.toFixed(2); if(analyser) analyser.smoothingTimeConstant = v; });

// spectrogram toggle
spectroToggle.addEventListener('change', (e)=>{
  const checked = e.target.checked;
  spectrogramCanvas.style.display = checked ? 'block' : 'none';
  if(checked && spectroCtx) spectroCtx.clearRect(0,0,spectrogramCanvas.width,spectrogramCanvas.height);
  currentSpectroX = 0;
});

// handle resize
window.addEventListener('resize', ()=>{ fitCanvases(); });

// init on load
window.addEventListener('load', ()=>{ fitCanvases(); ensureAudioContext(); updateEqParameters(); });
