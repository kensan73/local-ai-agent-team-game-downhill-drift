// Central tuning constants.

export const CONFIG = {
  road: {
    halfWidth: 4.75,        // m, two-lane mountain road
    segmentsPerSample: 1,   // road mesh uses centerline samples directly (2 m)
    edgeLineInset: 0.55,    // white edge line center inset from road edge (m)
    edgeLineWidth: 0.16,
    grooveHalf: 1.05,       // worn racing groove half width (m)
  },
  car: {
    length: 4.3,
    width: 1.78,
    wheelBase: 2.5,
    wheelRadius: 0.33,
    wheelWidth: 0.24,
    trackWidth: 1.56,       // wheel centre-to-centre across
    // physics
    engineAccel: 15.5,      // m/s^2 at full throttle (low speed)
    topSpeed: 46,           // m/s (~165 km/h)
    brakeAccel: 21,
    reverseMax: 9,
    dragK: 0.0075,          // quadratic drag coefficient
    rollK: 0.35,            // linear rolling resistance
    yawGain: 2.1,           // rad/s of heading rate at full lock, low speed
    yawSpeedFalloff: 0.016, // yaw rate reduction per m/s
    gripBase: 7.0,          // lateral velocity decay rate (1/s)
    gripSpeedFalloff: 0.055,
    handbrakeGripMul: 0.16,
    handbrakeYawKick: 1.35, // extra yaw impulse factor
    offroadGripMul: 0.5,
    offroadDrag: 1.5,       // extra linear decay when off tarmac
    slipScoreThreshold: 0.14, // rad
    slipMinSpeed: 6,        // m/s before scoring
  },
  camera: {
    dist: 8.2,
    height: 2.9,
    lookAhead: 8.5,
    fovBase: 60,
    fovSpeedAdd: 15,
    posDamp: 6.5,
    lookDamp: 9,
  },
  sky: {
    elevation: 9.5,         // degrees, low late-afternoon sun
    azimuth: 243,
    turbidity: 5.0,
    rayleigh: 2.4,
    mieCoefficient: 0.0032,
    mieDirectionalG: 0.82,
    sunColor: 0xffc98f,
    sunIntensity: 5.2,
    hemiSky: 0xbdd2f2,
    hemiGround: 0x8d8471,
    hemiIntensity: 0.38,
    fogColor: 0xd6cabb,
    fogDensity: 0.00022,
    exposure: 0.6,
  },
  quality: {
    high: { shadowMap: 2048, trees: 9000, shrubs: 3200, rocks: 900, godRays: true, bloom: true, pixelRatio: 1.75 },
    low:  { shadowMap: 1024, trees: 4200, shrubs: 1400, rocks: 450, godRays: false, bloom: false, pixelRatio: 1.0 },
  },
  score: {
    perSecondBase: 60,      // points/s at speed 20 m/s & slip 0.3 rad (scaled)
    comboMax: 8,
    comboGrowTime: 2.2,     // s of sustained drift per +1 combo
    comboGrace: 1.6,        // s without drift before combo resets
    hairpinBonus: 750,
  },
};