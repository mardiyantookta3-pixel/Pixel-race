/**
 * Turbo Moto 3D - Core Game Engine
 * Menggunakan HTML5, CSS3, dan Three.js (WebGL SDK) untuk game balap motor mobile.
 * Dioptimalkan untuk performa tinggi, kontrol multi-touch Android, dan audio sintesis offline.
 */

// --- GLOBAL GAME STATES & CONFIGS ---
const CONFIG = {
    roadWidth: 14,          // Lebar total jalan raya
    numLanes: 4,            // Jumlah jalur traffic
    laneCoords: [-5.25, -1.75, 1.75, 5.25], // Koordinat pusat X setiap jalur
    roadSegmentLength: 15,  // Jarak antar marka jalan / tiang
    gravity: 0.15,
};

let state = {
    isPlaying: false,
    isGameOver: false,
    score: 0,
    coins: 0,
    speed: 0,               // Kecepatan game saat ini (dalam satuan visual/frame)
    speedKmh: 0,            // Kecepatan dalam km/jam (untuk HUD)
    topSpeedKmh: 0,         // Catatan topspeed
    nitro: 50,              // Kapasitas nitro (0 - 100)
    maxNitro: 100,
    isNitroActive: false,
    
    // Status Input Kontrol
    input: {
        gas: false,
        brake: false,
        left: false,
        right: false,
        nitro: false
    },
    
    // Konfigurasi Kustomisasi Player
    bikeColor: 0xff3b30,    // Standar Merah
    atmosphere: 'day',      // day, sunset, night
    
    // Posisi lateral player
    playerX: 0,             // range: -5.8 s/d +5.8
    playerTilt: 0,          // Besaran miring kemudi (visual)
};

// --- AUDIO GENERATOR (NATIVE SYNTHESIZER EXTREMELY LIGHTWEIGHT & OFFLINE) ---
class EngineAudio {
    constructor() {
        this.ctx = null;
        this.osc1 = null; 
        this.osc2 = null;
        this.filter = null;
        this.masterGain = null;
        this.isInited = false;
    }
    
    init() {
        if (this.isInited) return;
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            this.ctx = new AudioCtx();
            
            // Master gain node
            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.setValueAtTime(0.0, this.ctx.currentTime);
            this.masterGain.connect(this.ctx.destination);
            
            // Lowpass filter untuk memberi sound silinder mesin padat bertenaga
            this.filter = this.ctx.createBiquadFilter();
            this.filter.type = 'lowpass';
            this.filter.Q.setValueAtTime(4.0, this.ctx.currentTime);
            this.filter.frequency.setValueAtTime(250, this.ctx.currentTime);
            this.filter.connect(this.masterGain);
            
            // Oscillator 1 (Sawtooth) - Utama mesin rumbles
            this.osc1 = this.ctx.createOscillator();
            this.osc1.type = 'sawtooth';
            this.osc1.frequency.setValueAtTime(55, this.ctx.currentTime);
            this.osc1.connect(this.filter);
            this.osc1.start(0);
            
            // Oscillator 2 (Triangle detuned) - Mempertebal getaran mesin bore-up
            this.osc2 = this.ctx.createOscillator();
            this.osc2.type = 'triangle';
            this.osc2.frequency.setValueAtTime(27.8, this.ctx.currentTime);
            this.osc2.connect(this.filter);
            this.osc2.start(0);
            
            this.isInited = true;
        } catch(e) {
            console.warn("Gagal inisialisasi Audio Web:", e);
        }
    }
    
    setSpeed(speedRatio, isAccel, isBrake, isNitro) {
        if (!this.isInited || !this.ctx) return;
        
        let targetFreq = 50 + (speedRatio * 150);
        let filterFreq = 180 + (speedRatio * 700);
        let volume = 0.12 + (speedRatio * 0.18);
        
        if (isNitro) {
            targetFreq += 100;       // Raungan RPM tinggi
            filterFreq += 1500;     // Lepas filter udara agar suara melengking
            volume = 0.45;
        } else if (isAccel) {
            targetFreq += 25;
            filterFreq += 150;
            volume += 0.05;
        } else if (isBrake) {
            targetFreq *= 0.70;      // Suara decel nge-bass
            filterFreq *= 0.65;
            volume = 0.08;
        }
        
        const now = this.ctx.currentTime;
        // Penurunan / kenaikan transisi suara yang sangat halus (RPM response)
        this.osc1.frequency.setTargetAtTime(targetFreq, now, 0.08);
        this.osc2.frequency.setTargetAtTime(targetFreq * 0.51, now, 0.08);
        this.filter.frequency.setTargetAtTime(filterFreq, now, 0.08);
        this.masterGain.gain.setTargetAtTime(volume, now, 0.12);
    }
    
    playCoinSound() {
        if (!this.isInited || !this.ctx) return;
        const now = this.ctx.currentTime;
        
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        
        osc.type = 'sine';
        osc.frequency.setValueAtTime(987.77, now); // B5 (Suara koin renyah)
        osc.frequency.setValueAtTime(1318.51, now + 0.07); // E6
        
        gain.gain.setValueAtTime(0.25, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        
        osc.start(now);
        osc.stop(now + 0.35);
    }
    
    playCrashSound() {
        if (!this.isInited || !this.ctx) return;
        const now = this.ctx.currentTime;
        
        // Buat sound effect ledakan ledakan crash putih (White noise generator)
        const bufferSize = this.ctx.sampleRate * 1.5;
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }
        
        const noiseNode = this.ctx.createBufferSource();
        noiseNode.buffer = buffer;
        
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(450, now);
        filter.frequency.exponentialRampToValueAtTime(20, now + 1.2);
        
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.81, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 1.3);
        
        noiseNode.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        
        noiseNode.start(now);
        noiseNode.stop(now + 1.35);
    }
    
    startEngine() {
        this.init();
        if (this.ctx) {
            this.ctx.resume();
            this.masterGain.gain.setTargetAtTime(0.15, this.ctx.currentTime, 0.4);
        }
    }
    
    stopEngine() {
        if (this.masterGain && this.ctx) {
            this.masterGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.4);
        }
    }
}

// Global engine sound
const engineSound = new EngineAudio();


// --- THREE.JS GRAPHICS BASE ---
let scene, camera, renderer;
let mainLight, ambientLight;

// Elemen 3D Bergerak (Endless Environment)
let playerBike;
let roadGroup;
let sideProps = [];         // Marka jalan, pembatas, tiang lampu neon
let trafficCars = [];       // AI mobil lawan
let coins = [];             // Koin mengambang
let particles = [];         // Sparkle exhaust flamer

function initThree() {
    const container = document.getElementById('game-container');
    
    // 1. Inisialisasi Scene
    scene = new THREE.Scene();
    
    // 2. Kamera Perspektif
    camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 800);
    // Atur posisi kamera di belakang motor default
    camera.position.set(0, 4.3, 8.5);
    camera.lookAt(0, 1.8, -10);

    // 3. WebGL Renderer yang dioptimalkan untuk mobile GPU
    renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5)); // Batasi rendering agar performa lancar di Android mid-range
    container.appendChild(renderer.domElement);

    // 4. Setup Pencahayaan
    ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
    scene.add(ambientLight);

    mainLight = new THREE.DirectionalLight(0xffffff, 1.0);
    mainLight.position.set(20, 40, 10);
    scene.add(mainLight);

    // Hubungkan Event resize layar
    window.addEventListener('resize', onWindowResize, false);
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}


// --- LINGKUNGAN / ATMOSPHERE SETUP ---
function applyAtmosphere(type) {
    state.atmosphere = type;
    const timeTextEle = document.getElementById('env-text');
    
    if (type === 'day') {
        scene.background = new THREE.Color(0xa3c8f7);
        scene.fog = new THREE.FogExp2(0xa3c8f7, 0.0035);
        ambientLight.color.setHex(0xffffff);
        ambientLight.intensity = 0.7;
        mainLight.color.setHex(0xffffff);
        mainLight.intensity = 1.05;
        mainLight.position.set(30, 60, 20);
        timeTextEle.innerText = "SIANG JALAN";
        timeTextEle.style.color = "#00f2fe";
        timeTextEle.style.borderLeftColor = "#00f2fe";
    } 
    else if (type === 'sunset') {
        scene.background = new THREE.Color(0x3e1f47);
        scene.fog = new THREE.FogExp2(0x3e1f47, 0.005);
        ambientLight.color.setHex(0xb26bb3);
        ambientLight.intensity = 0.45;
        mainLight.color.setHex(0xff6b35);
        mainLight.intensity = 1.1;
        mainLight.position.set(40, 25, 10);
        timeTextEle.innerText = "SENJA RAYA";
        timeTextEle.style.color = "#ff6b35";
        timeTextEle.style.borderLeftColor = "#ff6b35";
    } 
    else if (type === 'night') {
        scene.background = new THREE.Color(0x060610);
        scene.fog = new THREE.FogExp2(0x060610, 0.008);
        ambientLight.color.setHex(0x19194d);
        ambientLight.intensity = 0.35;
        mainLight.color.setHex(0x4d4d99);
        mainLight.intensity = 0.6;
        mainLight.position.set(-20, 30, -10);
        timeTextEle.innerText = "MALAM KELAM";
        timeTextEle.style.color = "#ff3b30";
        timeTextEle.style.borderLeftColor = "#ff3b30";
    }
}


// --- PEMBUATAN OBJEK 3D (LOW POLYGON GEOMETRY - TANPA ASSET LEPAS) ---

// 1. Pembuatan Motor Player
function buildMotorcycle() {
    const motorGroup = new THREE.Group();
    
    // Material
    const bodyMat = new THREE.MeshPhongMaterial({ color: state.bikeColor, shininess: 90 });
    const darkMat = new THREE.MeshPhongMaterial({ color: 0x1a1a1a, shininess: 40 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0xd0d0d0, metalness: 0.9, roughness: 0.1 });
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xffffff }); // Lampu Depan
    const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 }); // Lampu Belakang
    const exhaustFlameMat = new THREE.MeshBasicMaterial({ color: 0x00f2fe }); // Flame Nitro

    // Chassis / Body Sport
    const bodyGeom = new THREE.BoxGeometry(0.7, 0.9, 2.2);
    const bodyMesh = new THREE.Mesh(bodyGeom, bodyMat);
    bodyMesh.position.y = 0.85;
    motorGroup.add(bodyMesh);

    // Kaca Depan (Shield)
    const shieldGeom = new THREE.BoxGeometry(0.6, 0.4, 0.6);
    const shieldMesh = new THREE.Mesh(shieldGeom, new THREE.MeshPhongMaterial({ color: 0x00ccff, transparent: true, opacity: 0.7 }));
    shieldMesh.position.set(0, 1.35, -0.45);
    shieldMesh.rotation.x = -0.4;
    motorGroup.add(shieldMesh);

    // Ban Depan (Cylinder)
    const wheelGeom = new THREE.CylinderGeometry(0.42, 0.42, 0.35, 12);
    const wheelFront = new THREE.Mesh(wheelGeom, darkMat);
    wheelFront.rotation.z = Math.PI / 2;
    wheelFront.position.set(0, 0.42, -1.05);
    motorGroup.add(wheelFront);

    // Ban Belakang
    const wheelRear = new THREE.Mesh(wheelGeom, darkMat);
    wheelRear.rotation.z = Math.PI / 2;
    wheelRear.position.set(0, 0.42, 1.05);
    motorGroup.add(wheelRear);
    
    // Velg spoke metal
    const rimGeom = new THREE.CylinderGeometry(0.28, 0.28, 0.37, 8);
    const rimFront = new THREE.Mesh(rimGeom, metalMat);
    rimFront.rotation.z = Math.PI / 2;
    rimFront.position.copy(wheelFront.position);
    motorGroup.add(rimFront);

    const rimRear = new THREE.Mesh(rimGeom, metalMat);
    rimRear.rotation.z = Math.PI / 2;
    rimRear.position.copy(wheelRear.position);
    motorGroup.add(rimRear);

    // Stang Motor
    const barGeom = new THREE.CylinderGeometry(0.04, 0.04, 1.1, 8);
    const barMesh = new THREE.Mesh(barGeom, darkMat);
    barMesh.rotation.z = Math.PI / 2;
    barMesh.position.set(0, 1.25, -0.5);
    motorGroup.add(barMesh);

    // Kenalpot (Exhaust)
    const exhaustGeom = new THREE.CylinderGeometry(0.08, 0.1, 0.9, 8);
    const exhaustMesh = new THREE.Mesh(exhaustGeom, metalMat);
    exhaustMesh.rotation.x = 1.35; // Melengkung ke belakang atas
    exhaustMesh.position.set(0.38, 0.55, 0.85);
    motorGroup.add(exhaustMesh);

    // Lampu Depan (Headlight)
    const headlightGeom = new THREE.BoxGeometry(0.4, 0.15, 0.1);
    const headlightMesh = new THREE.Mesh(headlightGeom, lightMat);
    headlightMesh.position.set(0, 1.05, -1.11);
    motorGroup.add(headlightMesh);

    // Lampu Rem Belakang (Tail Light)
    const brakeGeom = new THREE.BoxGeometry(0.4, 0.1, 0.1);
    const brakeMesh = new THREE.Mesh(brakeGeom, tailLightMat);
    brakeMesh.position.set(0, 1.15, 1.11);
    motorGroup.add(brakeMesh);

    // Efek Gas Exhaust (Fire Flame)
    const flameGeom = new THREE.ConeGeometry(0.18, 0.6, 6);
    const flameMesh = new THREE.Mesh(flameGeom, exhaustFlameMat);
    flameMesh.rotation.x = -Math.PI / 2; // Mengarah lurus ke belakang pipa
    flameMesh.position.set(0.38, 0.72, 1.45);
    flameMesh.visible = false; // Muncul saat gas/nitro aktif
    motorGroup.add(flameMesh);
    motorGroup.flame = flameMesh; // Simpan reference

    scene.add(motorGroup);
    return motorGroup;
}

// Update Warna Cat Motor dinamis
function updateMotorcolor(hexString) {
    state.bikeColor = parseInt(hexString);
    if (playerBike) {
        playerBike.traverse((child) => {
            if (child.isMesh && child.material.name !== 'non-paintable') {
                // Cat ulang frame utama saja
                if (child.geometry.type === "BoxGeometry" && Math.abs(child.position.y - 0.85) < 0.1) {
                    child.material.color.setHex(state.bikeColor);
                }
            }
        });
    }
}

// 2. Pembuatan Struktur Jalan Raya
function buildHighway() {
    roadGroup = new THREE.Group();
    
    // Pavement Aspal
    const roadGeom = new THREE.PlaneGeometry(CONFIG.roadWidth, 1000);
    const roadMat = new THREE.MeshPhongMaterial({ 
        color: 0x1c1e24, 
        shininess: 12,
        side: THREE.DoubleSide 
    });
    const roadMesh = new THREE.Mesh(roadGeom, roadMat);
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(0, 0, -450); // Tarik jalan ke depan sana
    roadGroup.add(roadMesh);
    
    // Pembatas Jalan Tanah / Curb Samping (Kiri & Kanan)
    const sideGrassGeom = new THREE.PlaneGeometry(80, 1000);
    const grassMat = new THREE.MeshPhongMaterial({ color: 0x051a05, shininess: 5, side: THREE.DoubleSide });
    
    const leftGrass = new THREE.Mesh(sideGrassGeom, grassMat);
    leftGrass.rotation.x = -Math.PI / 2;
    leftGrass.position.set(-CONFIG.roadWidth/2 - 40, -0.01, -450);
    roadGroup.add(leftGrass);

    const rightGrass = leftGrass.clone();
    rightGrass.position.set(CONFIG.roadWidth/2 + 40, -0.01, -450);
    roadGroup.add(rightGrass);

    scene.add(roadGroup);

    // Bersihkan rintangan lama
    sideProps.forEach(ref => scene.remove(ref));
    sideProps = [];

    // Spawn Tiang dan Pembatas Baja Samping (Saling berjarak teratur)
    for (let z = 15; z > -750; z -= CONFIG.roadSegmentLength) {
        createHighwaySegmentScenery(z);
    }
}

// Tambah properti pembatas samping jalan di koordinat Z tertentu
function createHighwaySegmentScenery(z) {
    const sideX = CONFIG.roadWidth / 2; // 7 meter
    
    // Guardrail Logam (Kiri & Kanan) berbentuk Balok panjang
    const guardGeom = new THREE.BoxGeometry(0.2, 0.4, CONFIG.roadSegmentLength);
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x818c99, metalness: 0.8 });
    
    const leftGuard = new THREE.Mesh(guardGeom, metalMat);
    leftGuard.position.set(-sideX - 0.1, 0.4, z - CONFIG.roadSegmentLength/2);
    scene.add(leftGuard);
    sideProps.push(leftGuard);

    const rightGuard = new THREE.Mesh(guardGeom, metalMat);
    rightGuard.position.set(sideX + 0.1, 0.4, z - CONFIG.roadSegmentLength/2);
    scene.add(rightGuard);
    sideProps.push(rightGuard);

    // Lajur Garis Marka Putih Pembatas Jalan Samping
    const markerGeom = new THREE.PlaneGeometry(0.12, CONFIG.roadSegmentLength - 1);
    const markerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    
    const leftMarker = new THREE.Mesh(markerGeom, markerMat);
    leftMarker.rotation.x = -Math.PI / 2;
    leftMarker.position.set(-sideX + 0.15, 0.01, z - CONFIG.roadSegmentLength/2);
    scene.add(leftMarker);
    sideProps.push(leftMarker);

    const rightMarker = leftMarker.clone();
    rightMarker.position.set(sideX - 0.15, 0.01, z - CONFIG.roadSegmentLength/2);
    scene.add(rightMarker);
    sideProps.push(rightMarker);

    // Lajur Tengah Garis Kuning Dashed (Marka Pembatas Antara Jalur)
    const yellowMarkerGeom = new THREE.PlaneGeometry(0.15, 3);
    const yellowMarkerMat = new THREE.MeshBasicMaterial({ color: 0xffbb00, side: THREE.DoubleSide });
    
    // Spawn garis putus-putus di 3 garis pembagi lajur
    for (let lane = 1; lane < CONFIG.numLanes; lane++) {
        const laneX = -sideX + (lane * (CONFIG.roadWidth / CONFIG.numLanes));
        const yellowLine = new THREE.Mesh(yellowMarkerGeom, yellowMarkerMat);
        yellowLine.rotation.x = -Math.PI / 2;
        yellowLine.position.set(laneX, 0.015, z);
        scene.add(yellowLine);
        sideProps.push(yellowLine);
    }

    // Tiang Lampu Neon Jalanan (Hanya ditaruh tiap kelipatan kelipatan 2 segmen)
    if (Math.abs(z) % (CONFIG.roadSegmentLength * 2) === 0) {
        createStreetLight(sideX + 1.2, z, 'right');
        createStreetLight(-sideX - 1.2, z, 'left');
    }
}

// Tiang lampu neon samping jalan
function createStreetLight(x, z, side) {
    const postGroup = new THREE.Group();
    postGroup.position.set(x, 0, z);

    const metalMat = new THREE.MeshStandardMaterial({ color: 0x33333b, metalness: 0.8 });
    const lampGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe57f });

    // Tiang Vertikal
    const poleGeom = new THREE.CylinderGeometry(0.1, 0.1, 6.5, 6);
    const pole = new THREE.Mesh(poleGeom, metalMat);
    pole.position.y = 3.25;
    postGroup.add(pole);

    // Lengan Horisontal
    const armGeom = new THREE.CylinderGeometry(0.06, 0.06, 1.8, 6);
    const arm = new THREE.Mesh(armGeom, metalMat);
    arm.rotation.z = side === 'right' ? -Math.PI / 3 : Math.PI / 3;
    arm.position.set(side === 'right' ? -0.7 : 0.7, 6.2, 0);
    postGroup.add(arm);

    // Box Kap Lampu Neon
    const lampGeom = new THREE.BoxGeometry(0.4, 0.15, 0.8);
    const lamp = new THREE.Mesh(lampGeom, metalMat);
    lamp.position.set(side === 'right' ? -1.3 : 1.3, 6.5, 0);
    postGroup.add(lamp);

    // Neon Bulat Bercahaya
    const glassGeom = new THREE.BoxGeometry(0.3, 0.05, 0.7);
    const glass = new THREE.Mesh(glassGeom, lampGlowMat);
    glass.position.set(side === 'right' ? -1.3 : 1.3, 6.4, 0);
    postGroup.add(glass);

    // Pasang Pointlight neon jika suasana malam
    if (state.atmosphere === 'night') {
        const neonLight = new THREE.PointLight(0xfffae6, 0.9, 15, 0.35);
        neonLight.position.set(side === 'right' ? -1.3 : 1.3, 6.0, 0);
        postGroup.add(neonLight);
    }

    scene.add(postGroup);
    sideProps.push(postGroup);
}

// 3. Pembuatan Rintangan Lalu Lintas (AI Vehicle Factory)
class TrafficCar {
    constructor(lane, zPos) {
        this.lane = lane;
        this.startX = CONFIG.laneCoords[lane];
        this.z = zPos;
        
        // Jenis mobil: 0 = Sedan Sporty, 1 = Hatchback imut, 2 = Truk Besar
        const type = Math.floor(Math.random() * 3);
        this.type = type;

        // Kecepatan melaju mobil AI (Z bertambah seiring waktu)
        this.baseSpeed = 0.25 + (Math.random() * 0.2); // Kecepatan maju mobil AI sendiri

        this.mesh = this.buildMesh();
        this.mesh.position.set(this.startX, 0.02, this.z);
        scene.add(this.mesh);
    }

    buildMesh() {
        const carGroup = new THREE.Group();
        
        // Warna body random keren
        const bodyColors = [0xffcc00, 0x0088ff, 0x4cd964, 0xaf52de, 0xff9500, 0xffffff, 0x424242];
        const randomColor = bodyColors[Math.floor(Math.random() * bodyColors.length)];

        // Material standard
        const bodyMat = new THREE.MeshPhongMaterial({ color: randomColor, shininess: 70 });
        const wheelMat = new THREE.MeshPhongMaterial({ color: 0x111111, shininess: 20 });
        const windowMat = new THREE.MeshPhongMaterial({ color: 0x22222a, transparent: true, opacity: 0.8 });
        const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xe60000 }); // Tail brake light

        if (this.type === 0) {
            // LED SEDAN SPORTY
            // Body utama bawah
            const geomChassis = new THREE.BoxGeometry(1.65, 0.55, 3.8);
            const chassis = new THREE.Mesh(geomChassis, bodyMat);
            chassis.position.y = 0.42;
            carGroup.add(chassis);

            // Kabin kaca atas
            const geomCabin = new THREE.BoxGeometry(1.4, 0.45, 1.9);
            const cabin = new THREE.Mesh(geomCabin, windowMat);
            cabin.position.set(0, 0.88, -0.15);
            carGroup.add(cabin);
        } 
        else if (this.type === 1) {
            // HATCHBACK / SUV
            const geomChassis = new THREE.BoxGeometry(1.65, 0.7, 3.1);
            const chassis = new THREE.Mesh(geomChassis, bodyMat);
            chassis.position.y = 0.5;
            carGroup.add(chassis);

            const geomCabin = new THREE.BoxGeometry(1.45, 0.55, 1.7);
            const cabin = new THREE.Mesh(geomCabin, windowMat);
            cabin.position.set(0, 1.05, 0.2);
            carGroup.add(cabin);
        }
        else {
            // COURIER TRUCK BESAR
            const cabinGeom = new THREE.BoxGeometry(1.8, 0.9, 1.4);
            const cabin = new THREE.Mesh(cabinGeom, bodyMat);
            cabin.position.set(0, 0.65, -1.8);
            carGroup.add(cabin);

            // Kargo belakang aluminum box
            const cargoGeom = new THREE.BoxGeometry(1.85, 1.9, 3.8);
            const cargoMat = new THREE.MeshStandardMaterial({ color: 0xd6dadf, metalness: 0.8, roughness: 0.3 });
            const cargo = new THREE.Mesh(cargoGeom, cargoMat);
            cargo.position.set(0, 1.15, 0.8);
            carGroup.add(cargo);

            // Plat spoiler cabin
            const spGeom = new THREE.BoxGeometry(1.6, 0.3, 0.8);
            const sp = new THREE.Mesh(spGeom, bodyMat);
            sp.position.set(0, 1.25, -1.5);
            carGroup.add(sp);
        }

        // Tambah 4 Ban (Silinder Hitam)
        const tireGeom = new THREE.CylinderGeometry(0.35, 0.35, 0.32, 10);
        
        const wheelY = 0.35;
        const wZOffset = this.type === 2 ? 1.5 : (this.type === 1 ? 1.1 : 1.3);

        const flTire = new THREE.Mesh(tireGeom, wheelMat);
        flTire.rotation.z = Math.PI / 2;
        flTire.position.set(-0.85, wheelY, -wZOffset);
        carGroup.add(flTire);

        const frTire = flTire.clone();
        frTire.position.x = 0.85;
        carGroup.add(frTire);

        const rlTire = flTire.clone();
        rlTire.position.set(-0.85, wheelY, wZOffset);
        carGroup.add(rlTire);

        const rrTire = rlTire.clone();
        rrTire.position.x = 0.85;
        carGroup.add(rrTire);

        // Lampu Rem Belakang (Merah menyala redup)
        const lGlowL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.1), tailLightMat);
        lGlowL.position.set(-0.68, 0.48, this.type === 2 ? 2.71 : (this.type === 1 ? 1.56 : 1.91));
        carGroup.add(lGlowL);

        const lGlowR = lGlowL.clone();
        lGlowR.position.x = 0.68;
        carGroup.add(lGlowR);

        return carGroup;
    }

    update(playerSpeed) {
        // Objek traffic bergerak mundur mendekati kamera relatif terhadap speed player
        // relativeSpeed = playerSpeed - AI speed
        const relSpeed = playerSpeed - this.baseSpeed;
        this.z += relSpeed;
        this.mesh.position.z = this.z;
    }

    destroy() {
        scene.remove(this.mesh);
    }
}

// 4. Koin Emas Floating Raksasa
class GoldCoin {
    constructor(lane, zPos) {
        this.lane = lane;
        this.z = zPos;
        this.x = CONFIG.laneCoords[lane];
        this.y = 0.8 + (Math.sin(zPos) * 0.15); // Ketinggian koin bervariasi melayang
        
        // Buat model Koin Torus emas bersinar
        const torusGeom = new THREE.TorusGeometry(0.35, 0.09, 8, 20);
        const goldMat = new THREE.MeshStandardMaterial({ 
            color: 0xffcc00, 
            metalness: 0.95,
            roughness: 0.05,
            emissive: 0x5a4800
        });
        
        this.mesh = new THREE.Mesh(torusGeom, goldMat);
        this.mesh.position.set(this.x, this.y, this.z);
        scene.add(this.mesh);
    }

    update(playerSpeed, deltaTime) {
        // Rotasi berputar koin emas terus menerus
        this.mesh.rotation.y += 2.5 * deltaTime;
        
        // Bergerak relatif ke belakang sesuai laju motor
        this.z += playerSpeed;
        this.mesh.position.z = this.z;
        
        // Posisinya sedikit mengayun naik turun di udara
        this.mesh.position.y = this.y + (Math.sin(this.z * 0.1) * 0.15);
    }

    destroy() {
        scene.remove(this.mesh);
    }
}


// --- PARTICLE Exhaust SPARK & EXPLOSION FIREWORKS ---
function spawnFlameParticle() {
    if (!state.isPlaying || !playerBike) return;
    
    // Titik keluar asap knalpot
    const origin = new THREE.Vector3(0.38, 0.55, 1.15);
    origin.applyMatrix4(playerBike.matrixWorld);

    const size = 0.08 + (Math.random() * 0.1);
    const geom = new THREE.SphereGeometry(size, 4, 4);
    
    // Warna neon bervariasi ungu-cyan
    const flameColor = state.isNitroActive ? 0x00f2fe : 0xffaa00;
    const mat = new THREE.MeshBasicMaterial({ 
        color: flameColor,
        transparent: true,
        opacity: 0.85
    });

    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.copy(origin);
    
    // Kecepatan semburan ke belakang
    const vx = (Math.random() - 0.5) * 0.25;
    const vy = (Math.random() - 0.2) * 0.15;
    const vz = 0.5 + (state.speed * 0.5); // Melontar ke belakang searah angin

    particles.push({
        mesh: mesh,
        vx: vx,
        vy: vy,
        vz: vz,
        life: 1.0,  // Persentase sisa kehidupan
        decay: 0.04 + (Math.random() * 0.04)
    });

    scene.add(mesh);
}

// Particle splash mengumpulkan koin emas
function spawnCoinSplash(x, y, z) {
    const goldMat = new THREE.MeshBasicMaterial({ color: 0xffdd00 });
    const count = 12;
    for (let i = 0; i < count; i++) {
        const size = 0.05 + Math.random() * 0.06;
        const geom = new THREE.BoxGeometry(size, size, size);
        const mesh = new THREE.Mesh(geom, goldMat);
        mesh.position.set(x, y, z);
        
        // Semburan meledak ke segala arah 3D
        const angle = Math.random() * Math.PI * 2;
        const speed = 0.15 + (Math.random() * 0.2);
        const vx = Math.cos(angle) * speed;
        const vy = (Math.random() - 0.4) * 0.2;
        const vz = Math.sin(angle) * speed;

        particles.push({
            mesh: mesh,
            vx: vx,
            vy: vy,
            vz: vz,
            life: 1.0,
            decay: 0.05
        });
        scene.add(mesh);
    }
}

// Spark ledakan api hebat saat kecelakaan
function spawnCrashExplosion(x, y, z) {
    const colors = [0xff3b30, 0xff9500, 0xffcc00, 0x444444];
    const count = 45;
    for (let i = 0; i < count; i++) {
        const size = 0.2 + (Math.random() * 0.45);
        const geom = new THREE.BoxGeometry(size, size, size);
        const randCol = colors[Math.floor(Math.random() * colors.length)];
        const mat = new THREE.MeshBasicMaterial({ color: randCol, transparent: true, opacity: 0.9 });
        
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.set(x + (Math.random() - 0.5), y + (Math.random() - 0.5), z + (Math.random() - 0.5));
        
        const vx = (Math.random() - 0.5) * 1.5;
        const vy = 0.3 + (Math.random() * 2.2); // Melenting tinggi ke langit
        const vz = (Math.random() - 0.5) * 1.5;

        particles.push({
            mesh: mesh,
            vx: vx,
            vy: vy,
            vz: vz,
            life: 1.0,
            decay: 0.015 + (Math.random() * 0.01)
        });
        scene.add(mesh);
    }
}

// Loop update sisa umur partikel
function updateParticles(deltaTime) {
    const remaining = [];
    for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.life -= p.decay;
        
        if (p.life > 0) {
            p.mesh.position.x += p.vx;
            p.mesh.position.y += p.vy;
            p.mesh.position.z += p.vz;
            
            // Reduksi ukuran (fading scale)
            p.mesh.scale.set(p.life, p.life, p.life);
            
            // Fading opacity
            if (p.mesh.material.transparent) {
                p.mesh.material.opacity = p.life * 0.85;
            }
            
            remaining.push(p);
        } else {
            scene.remove(p.mesh);
        }
    }
    particles = remaining;
}


// --- SPAWNER MANAGERS (ENYAHKAN FLOATING MEMORY LEAKS) ---

function manageWorldSpawner(deltaTime) {
    if (!state.isPlaying || state.isGameOver) return;

    // 1. SCATTER ENV SP props (Dinding, lampu, tiang)
    // Semua elemen guardrail dll ditarik mundur relatif ke belakang
    const sPropsRemaining = [];
    sideProps.forEach((prop) => {
        prop.position.z += state.speed;  // Tarik ke belakang layar
        
        // Jika sudah di belakang kamera (Z > 20 unit), recycle ditarik jauh kembali ke depan
        if (prop.position.z > 20) {
            prop.position.z -= 750; // Langsung geser ke horizon jauh
        }
        sPropsRemaining.push(prop);
    });
    sideProps = sPropsRemaining;

    // 2. KELOLA TRAFFIC AI MOBIL
    // Cek batas maksimal mobil AI di jalan (misal maksimal 4 mobil aktif)
    if (trafficCars.length < 4 && Math.random() < 0.015) {
        spawnRandomTraffic();
    }

    const remainingCars = [];
    trafficCars.forEach((car) => {
        car.update(state.speed);
        
        // Jika lari keluar batas horizon depan/belakang, bebaskan mesh & hapus
        if (car.z > 25 || car.z < -800) {
            car.destroy();
        } else {
            remainingCars.push(car);
        }
    });
    trafficCars = remainingCars;

    // 3. KELOLA KOIN EMAS
    // Batas maksimal koin aktif di track (misal 5 koin)
    if (coins.length < 5 && Math.random() < 0.02) {
        spawnRandomCoin();
    }

    const remainingCoins = [];
    coins.forEach((coin) => {
        coin.update(state.speed, deltaTime);
        
        if (coin.z > 20) {
            coin.destroy();
        } else {
            remainingCoins.push(coin);
        }
    });
    coins = remainingCoins;
}

// Spawn mobil AI di lajur acak di batas kejauhan
function spawnRandomTraffic() {
    // Pilih lajur jalur yang kosong (hindari numpuk langsung)
    const lane = Math.floor(Math.random() * CONFIG.numLanes);
    const zPos = -320 - (Math.random() * 150); // Jarak spawn aman di kejauhan
    
    // Cek apakah di jalur tersebut dalam radius dekat sudah ada traffic lain
    let tooClose = false;
    trafficCars.forEach(car => {
        if (car.lane === lane && Math.abs(car.z - zPos) < 40) {
            tooClose = true;
        }
    });

    if (!tooClose) {
        const car = new TrafficCar(lane, zPos);
        trafficCars.push(car);
    }
}

// Spawn koin emas mengambang di jalur lajur jalan acak
function spawnRandomCoin() {
    const lane = Math.floor(Math.random() * CONFIG.numLanes);
    const zPos = -200 - (Math.random() * 200);
    
    // Cek tabrakan posisi koordinat dengan rintangan mobil AI
    let overlap = false;
    trafficCars.forEach(car => {
        if (car.lane === lane && Math.abs(car.z - zPos) < 15) {
            overlap = true;
        }
    });
    coins.forEach(coin => {
        if (coin.lane === lane && Math.abs(coin.z - zPos) < 8) {
            overlap = true;
        }
    });

    if (!overlap) {
        const coin = new GoldCoin(lane, zPos);
        coins.push(coin);
    }
}


// --- SISTEM KENDALI MOTOR & FISIKA GERAKAN ---

function updatePhysics(deltaTime) {
    if (!state.isPlaying || state.isGameOver) return;

    // 1. Akumulasi throttle gas / rem
    const accelRate = 0.0085;
    const brakeRate = 0.022;
    const drag = 0.004;

    // Cek nitro booster menyala
    // Nitro aktif jika ditekan, bahan bakar ada (>0), dan motor sedang digas melaju kencang
    if (state.input.nitro && state.nitro > 0 && state.input.gas && state.speed > 0.4) {
        state.isNitroActive = true;
        state.nitro -= 25 * deltaTime; // Sedot bahan bakar nitro
        if (state.nitro < 0) state.nitro = 0;
    } else {
        state.isNitroActive = false;
    }

    // Hitung kecepatan target
    let maxS = 1.35; // Batas kecepatan tertinggi standar
    if (state.isNitroActive) maxS = 2.15; // Dorongan super nitro 

    if (state.input.gas) {
        state.speed += accelRate;
        if (state.speed > maxS) state.speed = maxS;
    } else {
        // Perlambatan gesekan aspal alami
        state.speed -= drag;
        if (state.speed < 0) state.speed = 0;
    }

    // Jika rem ditekan kuat
    if (state.input.brake) {
        state.speed -= brakeRate;
        if (state.speed < 0) state.speed = 0;
    }

    // Konversi nilai speed fiktif jadi Km/Jam realistis untuk UI Speedometer
    // (Misal: speed fiktif 2.15 = 265 km/jam)
    state.speedKmh = Math.floor(state.speed * 123.2);
    if (state.speedKmh > state.topSpeedKmh) {
        state.topSpeedKmh = state.speedKmh;
    }

    // 2. Kemudi Setir (Kiri / Kanan) dengan akselerasi lateral halus
    const steerSpeed = 6.2 * deltaTime;
    const maxSteerX = CONFIG.roadWidth / 2 - 0.72; // Jangan sampai keluar pagar guardrail (sekitar 6.28m)

    if (state.input.left) {
        state.playerX -= steerSpeed;
        if (state.playerX < -maxSteerX) state.playerX = -maxSteerX;
        
        // Miringkan motor ke kiri secara bertahap saat meliuk
        state.playerTilt = THREE.MathUtils.lerp(state.playerTilt, 0.45, 0.15);
    } 
    else if (state.input.right) {
        state.playerX += steerSpeed;
        if (state.playerX > maxSteerX) state.playerX = maxSteerX;
        
        // Miringkan motor ke kanan secara bertahap
        state.playerTilt = THREE.MathUtils.lerp(state.playerTilt, -0.45, 0.15);
    } 
    else {
        // Kembalikan kemandirian posisi tegak jika setir dilepaskan
        state.playerTilt = THREE.MathUtils.lerp(state.playerTilt, 0.0, 0.2);
    }

    // Update posisi aktual mesh 3D motor di aspal
    if (playerBike) {
        playerBike.position.x = state.playerX;
        
        // Efek miring visual ke samping kiri / kanan
        playerBike.rotation.z = state.playerTilt; // Rolling sumbu Z
        playerBike.rotation.y = state.playerTilt * 0.5; // Mengarahkan kepala motor sedikit

        // Efek getar menyala asap knalpot
        if (state.input.gas || state.isNitroActive) {
            playerBike.flame.visible = true;
            // Getaran flamer flicker
            const scaleF = state.isNitroActive ? (1.5 + Math.random() * 0.5) : (0.7 + Math.random() * 0.3);
            playerBike.flame.scale.set(scaleF, scaleF, scaleF);
            
            // Ubah warna flamer api: Nitro = Cyan biru terang, Gas biasa = Oranye membara
            playerBike.flame.material.color.setHex(state.isNitroActive ? 0x00f2fe : 0xff7700);
            
            // Spawn ekor partikel exhaust asap
            if (Math.random() < 0.45) {
                spawnFlameParticle();
            }
        } else {
            playerBike.flame.visible = false;
        }
    }

    // 3. Efek Kecepatan Audio Sintetis Real-Time
    const ratio = state.speed / 1.35; // Kecepatan relatif standar
    engineSound.setSpeed(ratio, state.input.gas, state.input.brake, state.isNitroActive);

    // 4. Refill bahan bakar Nitro pelan-pelan jika melaju mulus
    if (!state.isNitroActive && state.speed > 0.3) {
        state.nitro += 3 * deltaTime; // Isi ulang stabil
        if (state.nitro > state.maxNitro) state.nitro = state.maxNitro;
    }
}


// --- DETEKSI KECELAKAAN (COLLISION ENGINE) & PEROLEHAN KOIN ---

function checkCollisions() {
    if (!state.isPlaying || state.isGameOver || !playerBike) return;

    const bikeBox = new THREE.Box3().setFromObject(playerBike);
    
    // Perkecil sedikit bounding box motor player untuk akurasi sensasi mengemudi jarak tipis
    const tolerance = 0.15;
    bikeBox.min.x += tolerance;
    bikeBox.max.x -= tolerance;
    
    // 1. Tabrakan dengan Mobil AI Traffic
    for (let i = 0; i < trafficCars.length; i++) {
        const car = trafficCars[i];
        const carBox = new THREE.Box3().setFromObject(car.mesh);
        
        // Perkecil juga sedikit toleransi mobil AI
        carBox.min.x += 0.12;
        carBox.max.x -= 0.12;
        carBox.min.z += 0.2;
        carBox.max.z -= 0.2;

        if (bikeBox.intersectsBox(carBox)) {
            // TERJADI TABRAKAN DAHSYAT!
            triggerGameOver();
            return;
        }
    }

    // 2. Pengumpulan Koin Emas
    const remainingCoins = [];
    for (let i = 0; i < coins.length; i++) {
        const coin = coins[i];
        
        // Hitung jarak Pythagoras 2D di atas aspal koin - motor
        // Ini responsif dan sangat ringan dibanding kalkulasi mesh presisi 3D
        const distZ = Math.abs(coin.z - playerBike.position.z);
        const distX = Math.abs(coin.x - playerBike.position.x);

        if (distZ < 1.7 && distX < 1.15) {
            // Koin berhasil dikumpulkan!
            state.coins++;
            state.score += 150; // Tambah Skor
            state.nitro += 18;  // Tambah suplai Nitro melimpah
            if (state.nitro > state.maxNitro) state.nitro = state.maxNitro;

            // Efek suara sintesis chime & efek splash letupan koin maskulin
            engineSound.playCoinSound();
            spawnCoinSplash(coin.x, coin.y, coin.z);

            coin.destroy(); // Hapus koin dari stage
        } else {
            remainingCoins.push(coin);
        }
    }
    coins = remainingCoins;
}


// --- DINAMIS MINIMAP ENGINE (2D CANVAS SPEED) ---

function drawMinimap() {
    const canvas = document.getElementById('minimap');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    
    // Bersihkan Kanvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Gambarkan garis jalan vertikal sederhana
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1;
    const w = canvas.width;
    const h = canvas.height;
    
    // Tiga garis pembatas lajur vertikal
    for (let i = 1; i < 4; i++) {
        const xCoord = (w / 4) * i;
        ctx.beginPath();
        ctx.setLineDash([5, 5]);
        ctx.moveTo(xCoord, 0);
        ctx.lineTo(xCoord, h);
        ctx.stroke();
    }
    
    // Tampilkan Koin Emas (Warna Emas Kuning)
    ctx.fillStyle = '#ffcc00';
    coins.forEach(coin => {
        // Konversikan koordinat Z 3D (-300 s/d 0) ke koordinat Y minimap (0 s/d h)
        // Koin berada di luar radar jika Z lebih jauh dari -200
        const mapY = h - ((Math.abs(coin.z) / 200) * h);
        if (mapY >= 0 && mapY <= h) {
            // Konversikan jalur X (-6 s/d 6) ke korelasi X minimap
            const mapX = w/2 + (coin.x / (CONFIG.roadWidth)) * w;
            ctx.beginPath();
            ctx.arc(mapX, mapY, 2.5, 0, Math.PI * 2);
            ctx.fill();
        }
    });

    // Tampilkan AI Mobil Lawan (Warna Merah Neon)
    ctx.fillStyle = '#ff3b30';
    trafficCars.forEach(car => {
        const mapY = h - ((Math.abs(car.z) / 200) * h);
        if (mapY >= 0 && mapY <= h) {
            const mapX = w/2 + (car.mesh.position.x / (CONFIG.roadWidth)) * w;
            ctx.beginPath();
            ctx.rect(mapX - 2.5, mapY - 4, 5, 8);
            ctx.fill();
        }
    });

    // Tampilkan Posisi Player Motor (Paling bawah tengah, Warna Hijau Glow)
    ctx.fillStyle = '#00f2fe';
    const playerMapX = w/2 + (state.playerX / (CONFIG.roadWidth)) * w;
    const playerMapY = h - 15; // Setinggi bawah minimap
    
    ctx.beginPath();
    ctx.arc(playerMapX, playerMapY, 3.5, 0, Math.PI * 2);
    ctx.fill();
    
    // Arah panah tipis penunjuk arah
    ctx.strokeStyle = '#00f2fe';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.setLineDash([]);
    ctx.moveTo(playerMapX, playerMapY);
    ctx.lineTo(playerMapX + state.playerTilt * 6, playerMapY - 8);
    ctx.stroke();
}


// --- MAIN GAME LIFECYCLE CONTROLLER ---

// Mulai Game Baru pertama kali
function startGame() {
    // Sembunyikan layar menu overlay
    document.getElementById('start-menu').classList.add('hidden');
    document.getElementById('game-over-screen').classList.add('hidden');
    
    // Inisialisasi ulang stat
    state.isPlaying = true;
    state.isGameOver = false;
    state.score = 0;
    state.coins = 0;
    state.speed = 0;
    state.playerX = 0;
    state.nitro = 50;
    
    // Bersihkan panggung rintangan berserakan jika ada sisa game lama
    trafficCars.forEach(car => car.destroy());
    trafficCars = [];
    coins.forEach(coin => coin.destroy());
    coins = [];
    particles.forEach(p => scene.remove(p.mesh));
    particles = [];

    // Terapkan Warna Motor & Waktu Pilihan Terbaru
    applyAtmosphere(state.atmosphere);
    buildHighway(); // Set up ulang tiang lampu jalan
    
    if (playerBike) {
        scene.remove(playerBike);
    }
    playerBike = buildMotorcycle();

    // Jalankan mesin suara raung synthesizer
    engineSound.startEngine();

    // Reset timer clock delta
    lastTime = performance.now();
}

function triggerGameOver() {
    state.isPlaying = false;
    state.isGameOver = true;
    state.speed = 0;

    // Hentikan flamer api
    if (playerBike && playerBike.flame) {
        playerBike.flame.visible = false;
    }

    // Efek guncangan kamera & ledakan kepingan motor hancur
    engineSound.playCrashSound();
    engineSound.stopEngine();
    
    if (playerBike) {
        spawnCrashExplosion(playerBike.position.x, 0.9, playerBike.position.z);
        scene.remove(playerBike);
        playerBike = null;
    }

    // Hitung Highscore tersimpan lokal di Memory Android SQLite / localstorage
    const savedHighScore = localStorage.getItem('turbo_moto_highscore') || 0;
    if (state.score > savedHighScore) {
        localStorage.setItem('turbo_moto_highscore', state.score);
        document.getElementById('high-score').innerText = state.score + " (REKOR BARU!)";
    } else {
        document.getElementById('high-score').innerText = savedHighScore;
    }

    // Tampilkan panel overlay game over
    document.getElementById('final-score').innerText = state.score;
    document.getElementById('final-coins').innerText = state.coins;
    document.getElementById('final-topspeed').innerText = state.topSpeedKmh;
    
    setTimeout(() => {
        document.getElementById('game-over-screen').classList.remove('hidden');
    }, 700);
}


// --- INTERPOLASI UPDATE VIEW DATA HUD (PER-FRAME COUNTER) ---

function updateHUD() {
    if (!state.isPlaying) return;
    
    // Formatter score padding
    const formattedScore = String(Math.floor(state.score)).padStart(5, '0');
    document.getElementById('score-val').innerText = formattedScore;
    document.getElementById('coin-val').innerText = state.coins;
    document.getElementById('speed-val').innerText = state.speedKmh;
    document.getElementById('top-speed-hud').innerText = state.topSpeedKmh;

    // Update Progress bar nitro
    const nitroPercent = (state.nitro / state.maxNitro) * 100;
    document.getElementById('nitro-bar').style.width = `${nitroPercent}%`;

    // Beri efek blur kemudi berguncang kencang (Camera shake) & speed warp tunnel
    const blurOverlay = document.getElementById('speed-blur');
    if (state.isNitroActive) {
        blurOverlay.classList.add('active');
        camera.fov = THREE.MathUtils.lerp(camera.fov, 74, 0.1); // FOV lebar warp speed
    } else {
        blurOverlay.classList.remove('active');
        camera.fov = THREE.MathUtils.lerp(camera.fov, 58, 0.1); // FOV normal santai
    }
    camera.updateProjectionMatrix();

    // Dinamis camera follow di belakang motor dengan guncangan alami
    if (playerBike) {
        // Guncangan kamera halus di kecepatan tinggi
        const shake = (state.speedKmh / 200) * 0.024 * (Math.random() - 0.5);
        camera.position.x = THREE.MathUtils.lerp(camera.position.x, state.playerX * 0.72 + shake, 0.15);
        camera.position.y = 4.3 + shake;
        camera.lookAt(state.playerX * 0.5, 1.3, -20);
    }
}


// --- GRAPHICS RENDER LOOP ---
let lastTime = 0;

function animate(timestamp) {
    requestAnimationFrame(animate);

    // Hitung sisa detak waktu (Delta Time) untuk menjaga FPS stabil independen
    let deltaTime = (timestamp - lastTime) / 1000;
    if (deltaTime > 0.1) deltaTime = 0.1; // Limit delta terputus
    lastTime = timestamp;

    if (state.isPlaying && !state.isGameOver) {
        // Tambah skor pasif seiring berkendara melaju kencang
        state.score += state.speedKmh * 0.035 * deltaTime;
        
        // Kelola update fisika kendaran
        updatePhysics(deltaTime);
        
        // Kelola melahirkan & menghapus rintangan
        manageWorldSpawner(deltaTime);
        
        // Cek tabrakan crash/koin
        checkCollisions();
        
        // Render 2D radar peta HUD
        drawMinimap();
        
        // Sinkronisasi data ke LCD Dashboard
        updateHUD();
    }

    // Kelola pergerakan partikel bebas asap knalpot
    updateParticles(deltaTime);

    // Terakhir: Gambar Scene 3D ke Layar CRT Handheld
    renderer.render(scene, camera);
}


// --- SISTEM PEMBACA INPUT KONTROL MULTI-TOUCH ---

function setupInputListeners() {
    // 1. INPUT KEYBOARD LAPTOP (UNTUK PENGUJIAN WEBVIEW / BROWSER EMULATOR)
    window.addEventListener('keydown', (e) => {
        if (!state.isPlaying) return;
        switch(e.code) {
            case 'ArrowLeft': case 'KeyA': state.input.left = true; break;
            case 'ArrowRight': case 'KeyD': state.input.right = true; break;
            case 'ArrowUp': case 'KeyW': state.input.gas = true; break;
            case 'ArrowDown': case 'KeyS': state.input.brake = true; break;
            case 'Space': state.input.nitro = true; break;
        }
    });

    window.addEventListener('keyup', (e) => {
        switch(e.code) {
            case 'ArrowLeft': case 'KeyA': state.input.left = false; break;
            case 'ArrowRight': case 'KeyD': state.input.right = false; break;
            case 'ArrowUp': case 'KeyW': state.input.gas = false; break;
            case 'ArrowDown': case 'KeyS': state.input.brake = false; break;
            case 'Space': state.input.nitro = false; break;
        }
    });

    // 2. INPUT TOMBOL SENTUH MOBILE (MULTITOUCH OPTIMIZED)
    const bindTouch = (id, eventStart, eventEnd, stateProperty) => {
        const element = document.getElementById(id);
        if (!element) return;
        
        const startHandler = (e) => {
            e.preventDefault();
            state.input[stateProperty] = true;
            
            // Nyalakan Web Audio engine jika masih tertidur
            if (state.isPlaying && !engineSound.isInited) {
                engineSound.startEngine();
            }
        };

        const endHandler = (e) => {
            e.preventDefault();
            state.input[stateProperty] = false;
        };

        element.addEventListener(eventStart, startHandler, {passive: false});
        element.addEventListener(eventEnd, endHandler, {passive: false});
    };

    // Hubungkan kontrol steer kiri kanan
    bindTouch('btn-left', 'touchstart', 'touchend', 'left');
    bindTouch('btn-right', 'touchstart', 'touchend', 'right');
    
    // Hubungkan gas, rem & boost
    bindTouch('btn-gas', 'touchstart', 'touchend', 'gas');
    bindTouch('btn-brake', 'touchstart', 'touchend', 'brake');
    bindTouch('btn-nitro', 'touchstart', 'touchend', 'nitro');

    // Integrasi dengan klik mouse biasa jika dijalankan di emulator PC
    const bindMouse = (id, stateProperty) => {
        const element = document.getElementById(id);
        if (!element) return;
        element.addEventListener('mousedown', () => { state.input[stateProperty] = true; });
        element.addEventListener('mouseup', () => { state.input[stateProperty] = false; });
        element.addEventListener('mouseleave', () => { state.input[stateProperty] = false; });
    };
    bindMouse('btn-left', 'left');
    bindMouse('btn-right', 'right');
    bindMouse('btn-gas', 'gas');
    bindMouse('btn-brake', 'brake');
    bindMouse('btn-nitro', 'nitro');
}


// --- INTERFACE MENU & KUSTOMISASI EVENT LISTENER ---

function setupMenuUI() {
    // 1. Tombol Customize Warna Motor
    const colorBtns = document.querySelectorAll('.color-btn');
    colorBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            colorBtns.forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
            const colorHex = btn.getAttribute('data-color');
            updateMotorcolor(colorHex);
        });
    });

    // 2. Tombol Pemilih Suasana Siang / Sunset / Malam
    const timeBtns = document.querySelectorAll('.time-btn');
    timeBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            timeBtns.forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
            const selectedTime = btn.getAttribute('data-time');
            applyAtmosphere(selectedTime);
        });
    });

    // 3. Tombol Start Racing
    document.getElementById('btn-start').addEventListener('click', () => {
        // Nyalakan engine audio pertama kali
        engineSound.startEngine();
        startGame();
    });

    // 4. Tombol Game Over (Restart)
    document.getElementById('btn-restart').addEventListener('click', () => {
        startGame();
    });

    // 5. Tombol Kembali ke Menu
    document.getElementById('btn-back-menu').addEventListener('click', () => {
        document.getElementById('game-over-screen').classList.add('hidden');
        document.getElementById('start-menu').classList.remove('hidden');
    });
}


// --- ENGINE FIRST TURN INITIALIZATION ---
window.onload = () => {
    // Bangun visual 3D
    initThree();
    
    // Bangun default aspal jalan raya
    buildHighway();
    
    // Siapkan atmosphere default SIANG
    applyAtmosphere('day');
    
    // Bangun pajangan motor di lobby menu
    playerBike = buildMotorcycle();
    
    // Set up Input listener kemudi & interaksi Tombol LCD
    setupInputListeners();
    setupMenuUI();
    
    // Jalankan perulangan gambar (Render Loop)
    lastTime = performance.now();
    requestAnimationFrame(animate);
};
