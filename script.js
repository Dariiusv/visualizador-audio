/* --- CONFIGURACIÓN GLOBAL --- */
let audioCtx;
let sourceNode;
let analyser;
let mediaElement;
let originalFileBuffer = null;

// Nodos de efectos
let eqFilters = [];
let compressorNode;
let limiterNode;

// Frecuencias ISO Estándar
const eqFrequencies = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

/* --- ELEMENTOS DEL DOM --- */
const fileInput = document.getElementById('fileInput');
const fileNameDisplay = document.getElementById('fileNameDisplay');
const canvas = document.getElementById('spectrumCanvas');
const exportBtn = document.getElementById('exportBtn');
const exportStatus = document.getElementById('exportStatus');

// Botones transporte
const playBtn = document.getElementById('playBtn');
const pauseBtn = document.getElementById('pauseBtn');
const stopBtn = document.getElementById('stopBtn');

// Params Compresor
const compParams = {
    thresh: document.getElementById('compThresh'),
    ratio: document.getElementById('compRatio'),
    attack: document.getElementById('compAttack'),
    release: document.getElementById('compRelease')
};
const compDisplays = {
    thresh: document.getElementById('compThreshVal'),
    ratio: document.getElementById('compRatioVal'),
    attack: document.getElementById('compAttackVal'),
    release: document.getElementById('compReleaseVal')
};

// Params Limitador
const limiterThresh = document.getElementById('limiterThresh');
const limiterDisplay = document.getElementById('limiterThreshVal');

/* --- GENERACIÓN DEL EQ (DOM) --- */
const eqContainer = document.getElementById('graphicEqContainer');
const eqInputs = [];

// Limpiamos el contenedor por si acaso
eqContainer.innerHTML = '';

eqFrequencies.forEach((freq, index) => {
    const bandDiv = document.createElement('div');
    bandDiv.className = 'eq-band';
    const labelText = freq >= 1000 ? (freq/1000) + 'k' : freq;

    bandDiv.innerHTML = `
        <span class="gain-val" id="eqVal${index}">0</span>
        <div class="slider-vertical-wrapper">
            <input type="range" id="eqBand${index}" min="-12" max="12" value="0" step="0.1">
        </div>
        <span class="freq-label">${labelText}</span>
    `;
    eqContainer.appendChild(bandDiv);
    
    const input = bandDiv.querySelector('input');
    const output = bandDiv.querySelector('.gain-val');
    eqInputs.push(input);

    input.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        output.textContent = (val > 0 ? '+' : '') + val.toFixed(1);
        if(eqFilters[index]) eqFilters[index].gain.value = val;
    });
});

document.getElementById('resetEqBtn').addEventListener('click', () => {
    eqInputs.forEach(input => {
        input.value = 0;
        input.dispatchEvent(new Event('input'));
    });
});

/* --- AUDIO ENGINE --- */
function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
    resizeCanvas();
}

fileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    // Resetear estados
    fileNameDisplay.textContent = file.name.toUpperCase();
    exportBtn.disabled = true;
    playBtn.disabled = true;
    exportStatus.textContent = "LOADING AUDIO...";
    
    try {
        initAudio();

        // 1. Configurar Reproductor (Streaming) - Esto es rápido
        if (mediaElement) {
            mediaElement.pause();
            mediaElement.src = ""; // Liberar memoria
            if(sourceNode) sourceNode.disconnect();
        }
        
        const fileURL = URL.createObjectURL(file);
        mediaElement = new Audio(fileURL);
        
        // IMPORTANTE: No usar crossOrigin para archivos locales/blob
        // mediaElement.crossOrigin = "anonymous"; 
        
        sourceNode = audioCtx.createMediaElementSource(mediaElement);
        
        // Construimos la cadena de audio inmediatamente para poder escuchar
        buildChain();

        // Habilitar reproducción YA (no esperamos a la decodificación para exportar)
        playBtn.disabled = false;
        pauseBtn.disabled = true;
        stopBtn.disabled = true;
        
        // 2. Preparar Exportación (Decoding) - Esto es lento y va en segundo plano
        exportStatus.textContent = "PREPARING EXPORT...";
        const arrayBuffer = await file.arrayBuffer();
        
        // Decodificamos
        originalFileBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        
        exportBtn.disabled = false;
        exportStatus.textContent = "READY TO RENDER";

    } catch (err) {
        console.error(err);
        fileNameDisplay.textContent = "ERROR LOADING FILE";
        exportStatus.textContent = "CHECK CONSOLE";
    }
});

function buildChain() {
    // Desconectar nodos antiguos si existen para evitar duplicación de señal
    // Una forma simple es desconectar el destino del analyzer si existe
    if(analyser) {
        try { compressorNode.disconnect(); } catch(e){}
    }

    let prevNode = sourceNode;
    eqFilters = [];

    // 1. EQ
    eqFrequencies.forEach((freq, i) => {
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.4;
        filter.gain.value = parseFloat(eqInputs[i].value);
        prevNode.connect(filter);
        prevNode = filter;
        eqFilters.push(filter);
    });

    // 2. Compresor
    compressorNode = audioCtx.createDynamicsCompressor();
    updateCompressor(); // Aplicar valores actuales de la UI
    prevNode.connect(compressorNode);
    prevNode = compressorNode;

    // 3. Limitador
    limiterNode = audioCtx.createDynamicsCompressor();
    updateLimiter(); // Aplicar valores actuales de la UI
    prevNode.connect(limiterNode);
    prevNode = limiterNode;

    // 4. Analizador
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 8192; 
    analyser.smoothingTimeConstant = 0.85;
    prevNode.connect(analyser);

    // 5. Salida
    analyser.connect(audioCtx.destination);

    // Iniciar loop visual
    drawSpectrum();
}

/* --- LOGIC UPDATES --- */
function updateCompressor() {
    if(!compressorNode) return;
    const t = parseFloat(compParams.thresh.value);
    const r = parseFloat(compParams.ratio.value);
    const a = parseFloat(compParams.attack.value);
    const rel = parseFloat(compParams.release.value);

    compressorNode.threshold.value = t;
    compressorNode.ratio.value = r;
    compressorNode.attack.value = a / 1000;
    compressorNode.release.value = rel / 1000;
    
    compDisplays.thresh.textContent = t + " dB";
    compDisplays.ratio.textContent = r.toFixed(1) + ":1";
    compDisplays.attack.textContent = a + " ms";
    compDisplays.release.textContent = rel + " ms";
}

function updateLimiter() {
    if(!limiterNode) return;
    const t = parseFloat(limiterThresh.value);
    limiterNode.threshold.value = t;
    limiterNode.ratio.value = 20; 
    limiterNode.attack.value = 0.001; 
    limiterNode.release.value = 0.1;
    
    limiterDisplay.textContent = t.toFixed(1) + " dB";
}

// Event Listeners para cambios en tiempo real
Object.values(compParams).forEach(el => el.addEventListener('input', updateCompressor));
limiterThresh.addEventListener('input', updateLimiter);

/* --- TRANSPORTE --- */
playBtn.addEventListener('click', () => { 
    if(audioCtx.state === 'suspended') audioCtx.resume();
    mediaElement.play(); 
    playBtn.disabled = true; pauseBtn.disabled = false; stopBtn.disabled = false;
});
pauseBtn.addEventListener('click', () => { 
    mediaElement.pause(); 
    playBtn.disabled = false; pauseBtn.disabled = true; 
});
stopBtn.addEventListener('click', () => { 
    mediaElement.pause(); mediaElement.currentTime = 0; 
    playBtn.disabled = false; pauseBtn.disabled = true; stopBtn.disabled = true; 
});

/* --- VISUALIZADOR PRO --- */
let canvasCtx = canvas.getContext('2d');

function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const wrapper = canvas.parentElement;
    if(wrapper) {
        const rect = wrapper.getBoundingClientRect();
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
        canvasCtx.scale(dpr, dpr);
    }
}
window.addEventListener('resize', resizeCanvas);

function drawSpectrum() {
    requestAnimationFrame(drawSpectrum);
    if(!analyser) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    analyser.getByteFrequencyData(dataArray);

    const width = canvas.width / (window.devicePixelRatio || 1);
    const height = canvas.height / (window.devicePixelRatio || 1);

    // Fondo
    canvasCtx.fillStyle = '#000';
    canvasCtx.fillRect(0, 0, width, height);

    // Rejilla
    canvasCtx.lineWidth = 1;
    canvasCtx.strokeStyle = '#222';
    canvasCtx.beginPath();
    for(let i=1; i<4; i++) {
        let y = (height/4) * i;
        canvasCtx.moveTo(0, y); canvasCtx.lineTo(width, y);
    }
    canvasCtx.stroke();

    // Curva
    canvasCtx.beginPath();
    canvasCtx.strokeStyle = '#00f0ff';
    canvasCtx.lineWidth = 2;

    for (let i = 0; i < bufferLength; i++) {
        if(i === 0) continue; 

        const value = dataArray[i];
        const percent = value / 255;
        const y = height - (percent * height);
        
        // Log Scale
        const logIndex = Math.log10(i) / Math.log10(bufferLength);
        const x = logIndex * width;

        if (i === 1) canvasCtx.moveTo(x, y);
        else canvasCtx.lineTo(x, y);
    }

    canvasCtx.stroke();

    // Relleno
    canvasCtx.lineTo(width, height);
    canvasCtx.lineTo(0, height);
    canvasCtx.closePath();
    const grad = canvasCtx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, 'rgba(0, 240, 255, 0.5)'); 
    grad.addColorStop(1, 'rgba(189, 0, 255, 0.1)');
    canvasCtx.fillStyle = grad;
    canvasCtx.fill();
}

/* --- EXPORTAR --- */
exportBtn.addEventListener('click', async () => {
    if(!originalFileBuffer) return;
    exportStatus.textContent = "RENDERING...";
    exportBtn.disabled = true;

    try {
        const offlineCtx = new OfflineAudioContext(
            originalFileBuffer.numberOfChannels,
            originalFileBuffer.length,
            originalFileBuffer.sampleRate
        );

        const source = offlineCtx.createBufferSource();
        source.buffer = originalFileBuffer;
        let prevNode = source;

        // Recrear cadena EQ
        eqFrequencies.forEach((freq, i) => {
            const filter = offlineCtx.createBiquadFilter();
            filter.type = 'peaking';
            filter.frequency.value = freq;
            filter.Q.value = 1.4;
            filter.gain.value = parseFloat(eqInputs[i].value);
            prevNode.connect(filter);
            prevNode = filter;
        });

        // Recrear Compresor
        const comp = offlineCtx.createDynamicsCompressor();
        comp.threshold.value = parseFloat(compParams.thresh.value);
        comp.ratio.value = parseFloat(compParams.ratio.value);
        comp.attack.value = parseFloat(compParams.attack.value) / 1000;
        comp.release.value = parseFloat(compParams.release.value) / 1000;
        prevNode.connect(comp);
        prevNode = comp;

        // Recrear Limitador
        const limit = offlineCtx.createDynamicsCompressor();
        limit.threshold.value = parseFloat(limiterThresh.value);
        limit.ratio.value = 20;
        limit.attack.value = 0.001;
        limit.release.value = 0.1;
        prevNode.connect(limit);
        prevNode = limit;

        prevNode.connect(offlineCtx.destination);
        
        source.start(0);
        const renderedBuffer = await offlineCtx.startRendering();
        
        exportStatus.textContent = "SAVING WAV...";
        downloadWav(renderedBuffer);
        
        exportStatus.textContent = "COMPLETED";
        exportBtn.disabled = false;
    } catch (e) {
        console.error(e);
        exportStatus.textContent = "EXPORT FAILED";
        exportBtn.disabled = false;
    }
});

function downloadWav(buffer) {
    const wavBlob = bufferToWave(buffer, buffer.length);
    const url = URL.createObjectURL(wavBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Master_Darius_${new Date().getTime()}.wav`;
    a.click();
}

function bufferToWave(abuffer, len) {
    let numOfChan = abuffer.numberOfChannels,
        length = len * numOfChan * 2 + 44,
        buffer = new ArrayBuffer(length),
        view = new DataView(buffer),
        channels = [], i, sample,
        offset = 0,
        pos = 0;

    function setUint16(data) { view.setUint16(pos, data, true); pos += 2; }
    function setUint32(data) { view.setUint32(pos, data, true); pos += 4; }

    setUint32(0x46464952); setUint32(length - 8); setUint32(0x45564157);
    setUint32(0x20746d66); setUint32(16); setUint16(1); setUint16(numOfChan);
    setUint32(abuffer.sampleRate); setUint32(abuffer.sampleRate * 2 * numOfChan);
    setUint16(numOfChan * 2); setUint16(16); setUint32(0x61746164); setUint32(length - pos - 4);

    for(i = 0; i < abuffer.numberOfChannels; i++) channels.push(abuffer.getChannelData(i));

    while(pos < len) {
        for(i = 0; i < numOfChan; i++) {
            sample = Math.max(-1, Math.min(1, channels[i][pos]));
            sample = (0.5 + sample < 0 ? sample * 32768 : sample * 32767)|0;
            view.setInt16(44 + offset, sample, true);
            offset += 2;
        }
        pos++;
    }
    return new Blob([buffer], {type: "audio/wav"});
}
