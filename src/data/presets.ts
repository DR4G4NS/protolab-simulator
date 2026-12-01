import { CircuitPreset, ProbePlacement } from '../types/circuit';

const EMPTY_PROBES: ProbePlacement = {
  psu: { ch1Pos: null, ch1Neg: null, ch2Pos: null, ch2Neg: null },
  multimeter: { redHole: null, blackHole: null },
  multimeter2: { redHole: null, blackHole: null },
  funcGen: { outHole: null, gndHole: null },
  oscilloscope: { ch1Hole: null, ch2Hole: null, gndHole: null },
  logicAnalyzer: { channels: [null, null, null, null] },
  voltageFlags: [],
};

const EXAMPLE_PRESETS: readonly CircuitPreset[] = [
  // ==========================================================================
  // 1. LED básico con resistencia (Ley de Ohm)
  // ==========================================================================
  {
    id: 'led-basic',
    name: '1. LED Básico y Ley de Ohm',
    category: 'Fundamentos DC',
    difficulty: 'Básico',
    description:
      'Circuito clásico de 5 V con resistencia limitadora de 220 Ω y LED rojo (~14 mA). Ideal para comprobar la Ley de Ohm y medir caídas de tensión.',
    recommendedTimeScale: 1,
    recommendedInstrumentTab: 'psu',
    recommendedDockOpen: false,
    instruments: {
      psu: { voltage: 5.0, currentLimit: 0.5, enabled: true, autoConnectRails: true },
      funcGen: { enabled: false },
      multimeter: { mode: 'vdc', hold: false, rel: false },
    },
    probes: {
      ...EMPTY_PROBES,
      multimeter: { redHole: 'c22-e', blackHole: 'rail-top-neg-21' },
    },
    circuit: {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'r1',
          type: 'resistor',
          label: 'R1',
          col: 18,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 220, powerRating: 0.25 },
        },
        {
          id: 'led1',
          type: 'led',
          label: 'LED1',
          col: 22,
          row: 'd',
          rotation: 0,
          span: 2,
          properties: { color: 'red' },
        },
      ],
      wires: [
        { id: 'w1', fromHole: 'rail-top-pos-14', toHole: 'c18-a', color: '#EF4444' },
        { id: 'w2', fromHole: 'c24-a', toHole: 'rail-top-neg-20', color: '#1E222B' },
      ],
    },
  },

  // ==========================================================================
  // 2. Divisor de voltaje con potenciómetro
  // ==========================================================================
  {
    id: 'voltage-divider',
    name: '2. Divisor de Voltaje con Potenciómetro',
    category: 'Fundamentos DC',
    difficulty: 'Básico',
    description:
      'Potenciómetro lineal de 10 kΩ alimentado a 5 V con puntas del multímetro en el cursor central (2.50 V al 50%). Gira el dial en vivo para variar el voltaje.',
    recommendedTimeScale: 1,
    recommendedInstrumentTab: 'multimeter',
    recommendedDockOpen: true,
    instruments: {
      psu: { voltage: 5.0, currentLimit: 0.5, enabled: true, autoConnectRails: true },
      funcGen: { enabled: false },
      multimeter: { mode: 'vdc', hold: false, rel: false },
    },
    probes: {
      ...EMPTY_PROBES,
      multimeter: { redHole: 'c32-c', blackHole: 'rail-top-neg-26' },
    },
    circuit: {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'r_pwr',
          type: 'resistor',
          label: 'R1',
          col: 12,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 330, powerRating: 0.25 },
        },
        {
          id: 'led_pwr',
          type: 'led',
          label: 'LED1',
          col: 16,
          row: 'd',
          rotation: 0,
          span: 2,
          properties: { color: 'green' },
        },
        {
          id: 'rv1',
          type: 'potentiometer',
          label: 'RV1',
          col: 26,
          row: 'd',
          rotation: 0,
          properties: { resistance: 10000, wiper: 0.5 },
        },
      ],
      wires: [
        { id: 'w_pwr_pos', fromHole: 'rail-top-pos-10', toHole: 'c12-a', color: '#EF4444' },
        { id: 'w_pwr_gnd', fromHole: 'c18-a', toHole: 'rail-top-neg-15', color: '#1E222B' },
        // Pin 1 (c26) -> GND, Pin 3 (c28) -> +5V so wiper 0..1 sweeps 0V..5V
        { id: 'w_pot_gnd', fromHole: 'c26-a', toHole: 'rail-top-neg-21', color: '#1E222B' },
        { id: 'w_pot_vcc', fromHole: 'rail-top-pos-23', toHole: 'c28-a', color: '#EF4444' },
        { id: 'w_pot_out', fromHole: 'c27-e', toHole: 'c32-e', color: '#F59E0B' },
      ],
    },
  },

  // ==========================================================================
  // 3. Oscilador astable NE555 (LED parpadeante + Osciloscopio)
  // ==========================================================================
  {
    id: 'ne555-astable',
    name: '3. Oscilador Astable NE555',
    category: 'Temporizadores y Reloj',
    difficulty: 'Intermedio',
    description:
      'Multivibrador astable con NE555 (~6.3 Hz). Observa la salida cuadrada (Pin 3, CH1) y la carga/descarga exponencial del condensador (Pin 2/6, CH2) en el osciloscopio.',
    recommendedTimeScale: 1,
    recommendedInstrumentTab: 'oscilloscope',
    recommendedDockOpen: true,
    instruments: {
      psu: { voltage: 5.0, currentLimit: 0.5, enabled: true, autoConnectRails: true },
      funcGen: { enabled: false },
      oscilloscope: {
        timeDiv: 0.05,
        ch1VDiv: 2,
        ch2VDiv: 2,
        ch1Offset: 0,
        ch2Offset: 0,
        triggerLevel: 2.0,
        triggerEdge: 'rising',
        triggerChannel: 1,
        running: true,
        ch1Enabled: true,
        ch2Enabled: true,
      },
    },
    probes: {
      ...EMPTY_PROBES,
      oscilloscope: { ch1Hole: 'c28-g', ch2Hole: 'c27-i', gndHole: 'rail-bot-neg-28' },
      multimeter: { redHole: 'c28-j', blackHole: 'rail-bot-neg-29' },
    },
    circuit: {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'u1',
          type: 'ic_555',
          label: 'U1',
          col: 26,
          row: 'e',
          rotation: 0,
          properties: {},
        },
        {
          id: 'r1',
          type: 'resistor',
          label: 'R1',
          col: 23,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 10000, powerRating: 0.25 },
        },
        {
          id: 'r2',
          type: 'resistor',
          label: 'R2',
          col: 27,
          row: 'b',
          rotation: 0,
          span: 4,
          properties: { resistance: 47000, powerRating: 0.25 },
        },
        {
          id: 'c1',
          type: 'capacitor_electrolytic',
          label: 'C1',
          col: 24,
          row: 'h',
          rotation: 180,
          span: 3,
          properties: { capacitance: 2.2e-6 },
        },
        {
          id: 'c2',
          type: 'capacitor_ceramic',
          label: 'C2',
          col: 29,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { capacitance: 10e-9 },
        },
        {
          id: 'r3',
          type: 'resistor',
          label: 'R3',
          col: 32,
          row: 'h',
          rotation: 0,
          span: 4,
          properties: { resistance: 220, powerRating: 0.25 },
        },
        {
          id: 'led1',
          type: 'led',
          label: 'LED1',
          col: 36,
          row: 'g',
          rotation: 0,
          span: 2,
          properties: { color: 'amber' },
        },
      ],
      wires: [
        { id: 'w1', fromHole: 'rail-top-pos-21', toHole: 'c26-a', color: '#EF4444' }, // Pin 8 VCC
        { id: 'w2', fromHole: 'c26-j', toHole: 'rail-bot-neg-21', color: '#1E222B' }, // Pin 1 GND
        { id: 'w3', fromHole: 'c29-j', toHole: 'rail-bot-pos-24', color: '#EF4444' }, // Pin 4 RST -> VCC
        { id: 'w4', fromHole: 'rail-top-pos-19', toHole: 'c23-a', color: '#EF4444' }, // R1 -> VCC
        { id: 'w5', fromHole: 'c31-d', toHole: 'c28-d', color: '#F59E0B' }, // R2 -> Pin 6 THRS
        { id: 'w6', fromHole: 'c28-c', toHole: 'c27-g', color: '#06B6D4' }, // Pin 6 -> Pin 2 TRIG
        { id: 'w7', fromHole: 'c24-j', toHole: 'rail-bot-neg-19', color: '#1E222B' }, // C1- -> GND
        { id: 'w8', fromHole: 'c33-a', toHole: 'rail-top-neg-27', color: '#1E222B' }, // C2 -> GND
        { id: 'w9', fromHole: 'c28-i', toHole: 'c32-i', color: '#10B981' }, // Pin 3 OUT -> R3
        { id: 'w10', fromHole: 'c38-j', toHole: 'rail-bot-neg-31', color: '#1E222B' }, // LED1 K -> GND
      ],
    },
  },

  // ==========================================================================
  // 4. Filtro pasa-bajas RC (Generador de funciones + Osciloscopio)
  // ==========================================================================
  {
    id: 'rc-lowpass',
    name: '4. Filtro Pasa-Bajas RC',
    category: 'Señales y Filtros AC',
    difficulty: 'Intermedio',
    description:
      'Filtro RC de primer orden (R=1 kΩ, C=1 µF, fc ≈ 159 Hz) excitado por el Generador de Funciones. Sube la frecuencia para ver la atenuación y el desfase entre CH1 y CH2.',
    recommendedTimeScale: 1,
    recommendedInstrumentTab: 'oscilloscope',
    recommendedDockOpen: true,
    instruments: {
      psu: { voltage: 5.0, currentLimit: 0.5, enabled: true, autoConnectRails: true },
      funcGen: {
        waveform: 'sine',
        frequency: 160,
        amplitude: 3.0,
        offset: 0,
        dutyCycle: 0.5,
        enabled: true,
      },
      oscilloscope: {
        timeDiv: 0.002,
        ch1VDiv: 2,
        ch2VDiv: 2,
        ch1Offset: 0,
        ch2Offset: 0,
        triggerLevel: 0,
        triggerEdge: 'rising',
        triggerChannel: 1,
        running: true,
        ch1Enabled: true,
        ch2Enabled: true,
      },
    },
    probes: {
      ...EMPTY_PROBES,
      oscilloscope: { ch1Hole: 'c20-e', ch2Hole: 'c24-e', gndHole: 'rail-top-neg-20' },
      multimeter: { redHole: 'c24-b', blackHole: 'rail-top-neg-21' },
    },
    circuit: {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'awg1',
          type: 'func_gen_source',
          label: 'AWG1',
          col: 16,
          row: 'd',
          rotation: 0,
          span: 2,
          properties: {},
        },
        {
          id: 'r1',
          type: 'resistor',
          label: 'R1',
          col: 20,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 1000, powerRating: 0.25 },
        },
        {
          id: 'c1',
          type: 'capacitor_ceramic',
          label: 'C1',
          col: 24,
          row: 'd',
          rotation: 0,
          span: 3,
          properties: { capacitance: 1e-6 },
        },
      ],
      wires: [
        { id: 'w1', fromHole: 'c16-b', toHole: 'c20-b', color: '#F59E0B' },
        { id: 'w2', fromHole: 'c18-a', toHole: 'rail-top-neg-15', color: '#1E222B' },
        { id: 'w3', fromHole: 'c27-a', toHole: 'rail-top-neg-22', color: '#1E222B' },
      ],
    },
  },

  // ==========================================================================
  // 5. Amplificador inversor con Op-Amp LM358
  // ==========================================================================
  {
    id: 'opamp-inverting',
    name: '5. Amplificador Inversor LM358',
    category: 'Analógica y Op-Amps',
    difficulty: 'Avanzado',
    description:
      'Amplificador inversor de fuente única (+12 V) con tierra virtual a 6 V y ganancia Av = −Rf/Rin = −2.2×. Compara la señal de entrada (CH1) y la salida invertida amplificada (CH2).',
    recommendedTimeScale: 1,
    recommendedInstrumentTab: 'oscilloscope',
    recommendedDockOpen: true,
    instruments: {
      psu: { voltage: 12.0, currentLimit: 0.5, enabled: true, autoConnectRails: true },
      funcGen: {
        waveform: 'sine',
        frequency: 100,
        amplitude: 1.0,
        offset: 6.0,
        dutyCycle: 0.5,
        enabled: true,
      },
      oscilloscope: {
        timeDiv: 0.005,
        ch1VDiv: 2,
        ch2VDiv: 2,
        ch1Offset: -3,
        ch2Offset: -3,
        triggerLevel: 6.0,
        triggerEdge: 'rising',
        triggerChannel: 1,
        running: true,
        ch1Enabled: true,
        ch2Enabled: true,
      },
    },
    probes: {
      ...EMPTY_PROBES,
      oscilloscope: { ch1Hole: 'c19-g', ch2Hole: 'c26-g', gndHole: 'rail-bot-neg-20' },
      multimeter: { redHole: 'c26-j', blackHole: 'rail-bot-neg-22' },
    },
    circuit: {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'u1',
          type: 'ic_lm358',
          label: 'U1',
          col: 26,
          row: 'e',
          rotation: 0,
          properties: {},
        },
        {
          id: 'awg1',
          type: 'func_gen_source',
          label: 'AWG1',
          col: 14,
          row: 'g',
          rotation: 0,
          span: 2,
          properties: {},
        },
        {
          id: 'r1',
          type: 'resistor',
          label: 'Rin',
          col: 19,
          row: 'h',
          rotation: 0,
          span: 4,
          properties: { resistance: 10000, powerRating: 0.25 },
        },
        {
          id: 'r2',
          type: 'resistor',
          label: 'Rf',
          col: 22,
          row: 'i',
          rotation: 0,
          span: 4,
          properties: { resistance: 22000, powerRating: 0.25 },
        },
        {
          id: 'r3',
          type: 'resistor',
          label: 'Rb1',
          col: 32,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 10000, powerRating: 0.25 },
        },
        {
          id: 'r4',
          type: 'resistor',
          label: 'Rb2',
          col: 32,
          row: 'g',
          rotation: 0,
          span: 4,
          properties: { resistance: 10000, powerRating: 0.25 },
        },
      ],
      wires: [
        { id: 'w_vcc', fromHole: 'rail-top-pos-21', toHole: 'c26-a', color: '#EF4444' }, // Pin 8 VCC
        { id: 'w_gnd', fromHole: 'c29-j', toHole: 'rail-bot-neg-24', color: '#1E222B' }, // Pin 4 GND
        { id: 'w_awg_gnd', fromHole: 'c16-j', toHole: 'rail-bot-neg-13', color: '#1E222B' },
        { id: 'w_in', fromHole: 'c14-h', toHole: 'c19-i', color: '#F59E0B' }, // AWG -> Rin
        { id: 'w_inv', fromHole: 'c23-g', toHole: 'c27-g', color: '#06B6D4' }, // Rin -> Pin 2 IN-
        { id: 'w_fb', fromHole: 'c22-g', toHole: 'c23-f', color: '#10B981' }, // Rf -> IN- node
        { id: 'w_rb1_vcc', fromHole: 'rail-top-pos-29', toHole: 'c36-a', color: '#EF4444' },
        { id: 'w_rb2_gnd', fromHole: 'c36-j', toHole: 'rail-bot-neg-29', color: '#1E222B' },
        { id: 'w_vref_mid', fromHole: 'c32-e', toHole: 'c32-f', color: '#A855F7' },
        { id: 'w_vref_in', fromHole: 'c32-h', toHole: 'c28-h', color: '#A855F7' }, // Vref 6V -> Pin 3 IN+
      ],
    },
  },

  // ==========================================================================
  // 6. Interruptor con transistor NPN 2N2222 y pulsador
  // ==========================================================================
  {
    id: 'bjt-switch',
    name: '6. Interruptor con Transistor NPN 2N2222',
    category: 'Semiconductores',
    difficulty: 'Básico',
    description:
      'Etapa de conmutación en emisor común. Mantén presionado el pulsador táctil en la protoboard para inyectar corriente de base (~0.43 mA), saturar el NPN y encender el LED.',
    recommendedTimeScale: 1,
    recommendedInstrumentTab: 'multimeter',
    recommendedDockOpen: true,
    instruments: {
      psu: { voltage: 5.0, currentLimit: 0.5, enabled: true, autoConnectRails: true },
      funcGen: { enabled: false },
      multimeter: { mode: 'vdc', hold: false, rel: false },
    },
    probes: {
      ...EMPTY_PROBES,
      multimeter: { redHole: 'c27-i', blackHole: 'rail-bot-neg-23' },
    },
    circuit: {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'btn1',
          type: 'pushbutton',
          label: 'BTN1',
          col: 16,
          row: 'e',
          rotation: 0,
          properties: { pressed: false },
        },
        {
          id: 'r1',
          type: 'resistor',
          label: 'Rb',
          col: 18,
          row: 'h',
          rotation: 0,
          span: 4,
          properties: { resistance: 10000, powerRating: 0.25 },
        },
        {
          id: 'q1',
          type: 'bjt_npn',
          label: 'Q1',
          col: 25,
          row: 'g',
          rotation: 0,
          properties: { beta: 150 },
        },
        {
          id: 'r2',
          type: 'resistor',
          label: 'Rc',
          col: 27,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 220, powerRating: 0.25 },
        },
        {
          id: 'led1',
          type: 'led',
          label: 'LED1',
          col: 27,
          row: 'e',
          rotation: 90,
          span: 1,
          properties: { color: 'green' },
        },
      ],
      wires: [
        { id: 'w1', fromHole: 'rail-top-pos-13', toHole: 'c16-a', color: '#EF4444' },
        { id: 'w2', fromHole: 'c22-g', toHole: 'c26-h', color: '#F59E0B' }, // Rb -> Base
        { id: 'w3', fromHole: 'c25-j', toHole: 'rail-bot-neg-20', color: '#1E222B' }, // Emitter -> GND
        { id: 'w4', fromHole: 'rail-top-pos-25', toHole: 'c31-a', color: '#EF4444' }, // +5V -> Rc
      ],
    },
  },

  // ==========================================================================
  // 7. Puertas lógicas 74HC00 NAND con DIP switch, LEDs y analizador lógico
  // ==========================================================================
  {
    id: 'logic-74hc00',
    name: '7. Lógica Digital 74HC00 (NAND / AND)',
    category: 'Electrónica Digital',
    difficulty: 'Intermedio',
    description:
      'Compuerta CMOS 74HC00 controlada con DIP switch (entradas A y B). La salida 1Y muestra NAND (LED verde) y 2Y invierte 1Y para formar AND (LED azul). Monitorea D0–D3 en el Analizador Lógico.',
    recommendedTimeScale: 1,
    recommendedInstrumentTab: 'logic',
    recommendedDockOpen: true,
    instruments: {
      psu: { voltage: 5.0, currentLimit: 0.5, enabled: true, autoConnectRails: true },
      funcGen: { enabled: false },
      logicAnalyzer: { enabled: true, sampleRate: 1000, thresholdVoltage: 2.5 },
    },
    probes: {
      ...EMPTY_PROBES,
      logicAnalyzer: { channels: ['c24-h', 'c25-h', 'c26-h', 'c29-h'] },
    },
    circuit: {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'dip1',
          type: 'dip_switch_4',
          label: 'DIP1',
          col: 14,
          row: 'e',
          rotation: 0,
          properties: { dipStates: [true, false, false, false] },
        },
        {
          id: 'r1',
          type: 'resistor',
          label: 'Rpd1',
          col: 14,
          row: 'h',
          rotation: 0,
          span: 4,
          properties: { resistance: 10000, powerRating: 0.25 },
        },
        {
          id: 'r2',
          type: 'resistor',
          label: 'Rpd2',
          col: 15,
          row: 'i',
          rotation: 0,
          span: 4,
          properties: { resistance: 10000, powerRating: 0.25 },
        },
        {
          id: 'u1',
          type: 'ic_74hc00',
          label: 'U1',
          col: 24,
          row: 'e',
          rotation: 0,
          properties: {},
        },
        {
          id: 'r3',
          type: 'resistor',
          label: 'R3',
          col: 33,
          row: 'g',
          rotation: 0,
          span: 4,
          properties: { resistance: 330, powerRating: 0.25 },
        },
        {
          id: 'led1',
          type: 'led',
          label: 'NAND',
          col: 37,
          row: 'h',
          rotation: 0,
          span: 2,
          properties: { color: 'green' },
        },
        {
          id: 'r4',
          type: 'resistor',
          label: 'R4',
          col: 33,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 330, powerRating: 0.25 },
        },
        {
          id: 'led2',
          type: 'led',
          label: 'AND',
          col: 37,
          row: 'd',
          rotation: 0,
          span: 2,
          properties: { color: 'blue' },
        },
      ],
      wires: [
        { id: 'w_dip1', fromHole: 'rail-top-pos-11', toHole: 'c14-a', color: '#EF4444' },
        { id: 'w_dip2', fromHole: 'rail-top-pos-12', toHole: 'c15-a', color: '#EF4444' },
        { id: 'w_pd1', fromHole: 'c18-j', toHole: 'rail-bot-neg-15', color: '#1E222B' },
        { id: 'w_pd2', fromHole: 'c19-j', toHole: 'rail-bot-neg-16', color: '#1E222B' },
        { id: 'w_vcc', fromHole: 'rail-top-pos-19', toHole: 'c24-a', color: '#EF4444' }, // Pin 14 VCC
        { id: 'w_gnd', fromHole: 'c30-j', toHole: 'rail-bot-neg-25', color: '#1E222B' }, // Pin 7 GND
        { id: 'w_inA', fromHole: 'c14-g', toHole: 'c24-g', color: '#F59E0B' }, // DIP1 -> 1A
        { id: 'w_inB', fromHole: 'c15-g', toHole: 'c25-g', color: '#06B6D4' }, // DIP2 -> 1B
        { id: 'w_g2a', fromHole: 'c26-g', toHole: 'c27-g', color: '#10B981' }, // 1Y -> 2A
        { id: 'w_g2b', fromHole: 'c27-h', toHole: 'c28-h', color: '#10B981' }, // 2A -> 2B
        { id: 'w_out1', fromHole: 'c26-i', toHole: 'c33-i', color: '#10B981' }, // 1Y -> R3
        { id: 'w_led1_k', fromHole: 'c39-j', toHole: 'rail-bot-neg-32', color: '#1E222B' },
        { id: 'w_out2', fromHole: 'c29-g', toHole: 'c33-e', color: '#3B82F6' }, // 2Y -> R4
        { id: 'w_led2_k', fromHole: 'c39-a', toHole: 'rail-top-neg-32', color: '#1E222B' },
      ],
    },
  },

  // ==========================================================================
  // 8. Rectificador de media onda con diodo 1N4007 y filtro capacitivo
  // ==========================================================================
  {
    id: 'half-wave-rectifier',
    name: '8. Rectificador de Media Onda + Filtro',
    category: 'Fuentes y Potencia',
    difficulty: 'Intermedio',
    description:
      'Diodo rectificador 1N4007 con condensador electrolítico de 47 µF y carga de 1 kΩ. Observa la conversión de senoidal AC (CH1) a corriente continua con rizado (CH2).',
    recommendedTimeScale: 1,
    recommendedInstrumentTab: 'oscilloscope',
    recommendedDockOpen: true,
    instruments: {
      psu: { voltage: 5.0, currentLimit: 0.5, enabled: true, autoConnectRails: true },
      funcGen: {
        waveform: 'sine',
        frequency: 60,
        amplitude: 6.0,
        offset: 0,
        dutyCycle: 0.5,
        enabled: true,
      },
      oscilloscope: {
        timeDiv: 0.005,
        ch1VDiv: 2,
        ch2VDiv: 2,
        ch1Offset: 0,
        ch2Offset: 0,
        triggerLevel: 0,
        triggerEdge: 'rising',
        triggerChannel: 1,
        running: true,
        ch1Enabled: true,
        ch2Enabled: true,
      },
    },
    probes: {
      ...EMPTY_PROBES,
      oscilloscope: { ch1Hole: 'c20-e', ch2Hole: 'c28-e', gndHole: 'rail-top-neg-23' },
      multimeter: { redHole: 'c28-d', blackHole: 'rail-top-neg-24' },
    },
    circuit: {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'awg1',
          type: 'func_gen_source',
          label: 'AWG1',
          col: 15,
          row: 'd',
          rotation: 0,
          span: 2,
          properties: {},
        },
        {
          id: 'd1',
          type: 'diode',
          label: 'D1',
          col: 20,
          row: 'c',
          rotation: 0,
          span: 3,
          properties: {},
        },
        {
          id: 'c1',
          type: 'capacitor_electrolytic',
          label: 'C1',
          col: 23,
          row: 'd',
          rotation: 0,
          span: 3,
          properties: { capacitance: 47e-6 },
        },
        {
          id: 'r1',
          type: 'resistor',
          label: 'RL',
          col: 28,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 1000, powerRating: 0.25 },
        },
      ],
      wires: [
        { id: 'w1', fromHole: 'c15-b', toHole: 'c20-b', color: '#F59E0B' },
        { id: 'w2', fromHole: 'c17-a', toHole: 'rail-top-neg-14', color: '#1E222B' },
        { id: 'w3', fromHole: 'c26-a', toHole: 'rail-top-neg-21', color: '#1E222B' },
        { id: 'w4', fromHole: 'c23-b', toHole: 'c28-b', color: '#06B6D4' },
        { id: 'w5', fromHole: 'c32-a', toHole: 'rail-top-neg-26', color: '#1E222B' },
      ],
    },
  },

  // ==========================================================================
  // 9. Regulador de tensión con diodo Zener 5.1V
  // ==========================================================================
  {
    id: 'zener-regulator',
    name: '9. Regulador de Tensión Zener 5.1V',
    category: 'Fuentes y Potencia',
    difficulty: 'Intermedio',
    description:
      'Regulador paralelo con diodo Zener de 5.1 V en polarización inversa. Varía la Fuente de Banco entre 8 V y 15 V y comprueba que la tensión en la carga permanece estable en ~5.1 V.',
    recommendedTimeScale: 1,
    recommendedInstrumentTab: 'multimeter',
    recommendedDockOpen: true,
    instruments: {
      psu: { voltage: 12.0, currentLimit: 0.5, enabled: true, autoConnectRails: true },
      funcGen: { enabled: false },
      multimeter: { mode: 'vdc', hold: false, rel: false },
    },
    probes: {
      ...EMPTY_PROBES,
      multimeter: { redHole: 'c28-e', blackHole: 'rail-top-neg-24' },
    },
    circuit: {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'r1',
          type: 'resistor',
          label: 'Rs',
          col: 18,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 220, powerRating: 0.5 },
        },
        {
          id: 'dz1',
          type: 'zener',
          label: 'DZ1',
          col: 22,
          row: 'd',
          rotation: 180, // Cathode (K) at c22-d (+out), Anode (A) at c25-d (GND)
          span: 3,
          properties: { vZener: 5.1 },
        },
        {
          id: 'r2',
          type: 'resistor',
          label: 'RL',
          col: 28,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 1000, powerRating: 0.25 },
        },
      ],
      wires: [
        { id: 'w1', fromHole: 'rail-top-pos-15', toHole: 'c18-a', color: '#EF4444' },
        { id: 'w2', fromHole: 'c25-a', toHole: 'rail-top-neg-20', color: '#1E222B' },
        { id: 'w3', fromHole: 'c22-b', toHole: 'c28-b', color: '#06B6D4' },
        { id: 'w4', fromHole: 'c32-a', toHole: 'rail-top-neg-26', color: '#1E222B' },
      ],
    },
  },

  // ==========================================================================
  // 10. Display de 7 segmentos controlado por DIP switch
  // ==========================================================================
  {
    id: 'seven-segment-dip',
    name: '10. Display 7 Segmentos con DIP Switch',
    category: 'Electrónica Digital',
    difficulty: 'Básico',
    description:
      'Display de 7 segmentos de cátodo común con 8 resistencias limitadoras individuales de 330 Ω y doble interruptor DIP ×4 para encender cada segmento (a–g + dp) y formar dígitos.',
    recommendedTimeScale: 1,
    recommendedInstrumentTab: 'psu',
    recommendedDockOpen: false,
    instruments: {
      psu: { voltage: 5.0, currentLimit: 0.5, enabled: true, autoConnectRails: true },
      funcGen: { enabled: false },
    },
    probes: { ...EMPTY_PROBES },
    circuit: {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'dip1',
          type: 'dip_switch_4',
          label: 'DIP A–D',
          col: 14,
          row: 'e',
          rotation: 0,
          properties: { dipStates: [true, true, true, true] }, // a, b, c, d ON
        },
        {
          id: 'dip2',
          type: 'dip_switch_4',
          label: 'DIP E–DP',
          col: 20,
          row: 'e',
          rotation: 0,
          properties: { dipStates: [false, false, true, true] }, // g, dp ON -> "3."
        },
        // 8 vertical 330Ω resistors straddling center trench (e <-> f) in cols 26..33
        { id: 'ra', type: 'resistor', label: 'Ra', col: 26, row: 'e', rotation: 90, span: 1, properties: { resistance: 330, powerRating: 0.25 } },
        { id: 'rb', type: 'resistor', label: 'Rb', col: 27, row: 'e', rotation: 90, span: 1, properties: { resistance: 330, powerRating: 0.25 } },
        { id: 'rc', type: 'resistor', label: 'Rc', col: 28, row: 'e', rotation: 90, span: 1, properties: { resistance: 330, powerRating: 0.25 } },
        { id: 'rd', type: 'resistor', label: 'Rd', col: 29, row: 'e', rotation: 90, span: 1, properties: { resistance: 330, powerRating: 0.25 } },
        { id: 're', type: 'resistor', label: 'Re', col: 30, row: 'e', rotation: 90, span: 1, properties: { resistance: 330, powerRating: 0.25 } },
        { id: 'rf', type: 'resistor', label: 'Rf', col: 31, row: 'e', rotation: 90, span: 1, properties: { resistance: 330, powerRating: 0.25 } },
        { id: 'rg', type: 'resistor', label: 'Rg', col: 32, row: 'e', rotation: 90, span: 1, properties: { resistance: 330, powerRating: 0.25 } },
        { id: 'rdp', type: 'resistor', label: 'Rdp', col: 33, row: 'e', rotation: 90, span: 1, properties: { resistance: 330, powerRating: 0.25 } },
        {
          id: 'disp1',
          type: 'seven_segment',
          label: 'DISP1',
          col: 37,
          row: 'e',
          rotation: 0,
          properties: { color: 'red', commonAnode: false },
        },
      ],
      wires: [
        // Power to DIP1 & DIP2 top sides
        { id: 'w_d1_1', fromHole: 'rail-top-pos-11', toHole: 'c14-a', color: '#EF4444' },
        { id: 'w_d1_2', fromHole: 'rail-top-pos-12', toHole: 'c15-a', color: '#EF4444' },
        { id: 'w_d1_3', fromHole: 'rail-top-pos-13', toHole: 'c16-a', color: '#EF4444' },
        { id: 'w_d1_4', fromHole: 'rail-top-pos-14', toHole: 'c17-a', color: '#EF4444' },
        { id: 'w_d2_1', fromHole: 'rail-top-pos-16', toHole: 'c20-a', color: '#EF4444' },
        { id: 'w_d2_2', fromHole: 'rail-top-pos-17', toHole: 'c21-a', color: '#EF4444' },
        { id: 'w_d2_3', fromHole: 'rail-top-pos-18', toHole: 'c22-a', color: '#EF4444' },
        { id: 'w_d2_4', fromHole: 'rail-top-pos-19', toHole: 'c23-a', color: '#EF4444' },
        // DIP outputs to resistor inputs
        { id: 'w_sa_in', fromHole: 'c14-g', toHole: 'c26-g', color: '#F59E0B' }, // a
        { id: 'w_sb_in', fromHole: 'c15-h', toHole: 'c27-h', color: '#F97316' }, // b
        { id: 'w_sc_in', fromHole: 'c16-i', toHole: 'c28-c', color: '#10B981' }, // c
        { id: 'w_sd_in', fromHole: 'c17-j', toHole: 'c29-c', color: '#06B6D4' }, // d
        { id: 'w_se_in', fromHole: 'c20-g', toHole: 'c30-c', color: '#3B82F6' }, // e
        { id: 'w_sf_in', fromHole: 'c21-h', toHole: 'c31-h', color: '#A855F7' }, // f
        { id: 'w_sg_in', fromHole: 'c22-i', toHole: 'c32-i', color: '#84CC16' }, // g
        { id: 'w_sdp_in', fromHole: 'c23-j', toHole: 'c33-c', color: '#E5E7EB' }, // dp
        // Resistor outputs to DISP1 segments (col 37..41)
        // Top row of DISP1: g=c37-e, f=c38-e, COM2=c39-e, a=c40-e, b=c41-e
        // Bot row of DISP1: e=c37-f, d=c38-f, COM1=c39-f, c=c40-f, dp=c41-f
        { id: 'w_sa_out', fromHole: 'c26-d', toHole: 'c40-d', color: '#F59E0B' }, // a
        { id: 'w_sb_out', fromHole: 'c27-c', toHole: 'c41-c', color: '#F97316' }, // b
        { id: 'w_sc_out', fromHole: 'c28-g', toHole: 'c40-g', color: '#10B981' }, // c
        { id: 'w_sd_out', fromHole: 'c29-h', toHole: 'c38-h', color: '#06B6D4' }, // d
        { id: 'w_se_out', fromHole: 'c30-i', toHole: 'c37-i', color: '#3B82F6' }, // e
        { id: 'w_sf_out', fromHole: 'c31-b', toHole: 'c38-b', color: '#A855F7' }, // f
        { id: 'w_sg_out', fromHole: 'c32-a', toHole: 'c37-a', color: '#84CC16' }, // g
        { id: 'w_sdp_out', fromHole: 'c33-j', toHole: 'c41-j', color: '#E5E7EB' }, // dp
        // Common cathodes to GND
        { id: 'w_com1', fromHole: 'c39-j', toHole: 'rail-bot-neg-32', color: '#1E222B' },
        { id: 'w_com2', fromHole: 'c39-a', toHole: 'rail-top-neg-32', color: '#1E222B' },
      ],
    },
  },

  // ==========================================================================
  // 11. Relé 5V + Motor DC con diodo flyback
  // ==========================================================================
  {
    id: 'relay-dc-motor',
    name: '11. Relé 5V + Motor DC (Flyback)',
    category: 'Electromecánica',
    difficulty: 'Intermedio',
    description:
      'Control electromecánico con relé SPDT de 5 V, diodo flyback 1N4007 de protección y motor DC con inercia de giro. Conmuta SW1 en la placa para escuchar el clic y cambiar entre reposo (NC) y marcha (NO).',
    recommendedTimeScale: 1,
    recommendedInstrumentTab: 'psu',
    recommendedDockOpen: false,
    instruments: {
      psu: { voltage: 5.0, currentLimit: 1.0, enabled: true, autoConnectRails: true },
      funcGen: { enabled: false },
      multimeter: { mode: 'vdc', hold: false, rel: false },
    },
    probes: {
      ...EMPTY_PROBES,
      multimeter: { redHole: 'c28-j', blackHole: 'rail-bot-neg-23' },
      voltageFlags: ['c20-d', 'c28-f'],
    },
    circuit: {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'sw1',
          type: 'switch_spdt',
          label: 'SW1',
          col: 14,
          row: 'c',
          rotation: 0,
          properties: { switchState: 'A' },
        },
        {
          id: 'd1',
          type: 'diode',
          label: 'D1',
          col: 19,
          row: 'e',
          rotation: 270, // A at c19-f (GND), K at c19-e (COIL+)
          span: 1,
          properties: {},
        },
        {
          id: 'k1',
          type: 'relay_spdt',
          label: 'K1',
          col: 20,
          row: 'e',
          rotation: 0,
          properties: { coilVoltage: 5 },
        },
        {
          id: 'm1',
          type: 'dc_motor',
          label: 'M1',
          col: 28,
          row: 'g',
          rotation: 0,
          span: 3,
          properties: { ratedVoltage: 9 },
        },
        {
          id: 'r1',
          type: 'resistor',
          label: 'R1',
          col: 34,
          row: 'h',
          rotation: 0,
          span: 4,
          properties: { resistance: 220, wattage: 0.25, powerRating: 0.25 },
        },
        {
          id: 'led1',
          type: 'led',
          label: 'RUN',
          col: 38,
          row: 'g',
          rotation: 0,
          span: 2,
          properties: { color: 'green' },
        },
        {
          id: 'r2',
          type: 'resistor',
          label: 'R2',
          col: 28,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 220, wattage: 0.25, powerRating: 0.25 },
        },
        {
          id: 'led2',
          type: 'led',
          label: 'IDLE',
          col: 32,
          row: 'd',
          rotation: 0,
          span: 2,
          properties: { color: 'amber' },
        },
      ],
      wires: [
        { id: 'w_sw_vcc', fromHole: 'rail-top-pos-11', toHole: 'c14-a', color: '#EF4444' },
        { id: 'w_sw_coil', fromHole: 'c15-b', toHole: 'c20-b', color: '#FF5C1A' },
        { id: 'w_fb_pos', fromHole: 'c19-c', toHole: 'c20-c', color: '#EAB308' },
        { id: 'w_fb_neg', fromHole: 'c19-h', toHole: 'c20-h', color: '#1E222B' },
        { id: 'w_coil_gnd', fromHole: 'c20-j', toHole: 'rail-bot-neg-16', color: '#1E222B' },
        { id: 'w_com_vcc', fromHole: 'rail-top-pos-18', toHole: 'c22-a', color: '#EF4444' },
        { id: 'w_no_m1', fromHole: 'c24-g', toHole: 'c28-h', color: '#10B981' },
        { id: 'w_m1_gnd', fromHole: 'c31-j', toHole: 'rail-bot-neg-25', color: '#1E222B' },
        { id: 'w_m1_led', fromHole: 'c28-i', toHole: 'c34-i', color: '#10B981' },
        { id: 'w_led1_k', fromHole: 'c40-j', toHole: 'rail-bot-neg-33', color: '#1E222B' },
        { id: 'w_nc_r2', fromHole: 'c24-c', toHole: 'c28-b', color: '#EAB308' },
        { id: 'w_led2_k', fromHole: 'c34-a', toHole: 'rail-top-neg-28', color: '#1E222B' },
      ],
    },
  },

  // ==========================================================================
  // 12. Laboratorio Térmico: Fusible y Sobrecarga
  // ==========================================================================
  {
    id: 'thermal-fuse-lab',
    name: '12. Laboratorio Térmico y Fusible',
    category: 'Protección y Fallos',
    difficulty: 'Intermedio',
    description:
      'Arranca en modo seguro (SW1=A, SW2=B). Activa la cámara Térmica: cambia SW1→B para fundir el fusible F1 de 250 mA, o cambia SW2→A para sobrecargar R3 (47 Ω 1/4W) y hacer explotar C1 (6.3 V a 12 V). ¡Luego usa Reparar!',
    recommendedTimeScale: 1,
    recommendedInstrumentTab: 'psu',
    recommendedDockOpen: false,
    instruments: {
      psu: { voltage: 12.0, currentLimit: 1.5, enabled: true, autoConnectRails: true },
      funcGen: { enabled: false },
      multimeter: { mode: 'vdc', hold: false, rel: false },
    },
    probes: {
      ...EMPTY_PROBES,
      multimeter: { redHole: 'c19-e', blackHole: 'rail-top-neg-15' },
      voltageFlags: ['c19-d', 'c18-g'],
    },
    circuit: {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'f1',
          type: 'fuse',
          label: 'F1',
          col: 14,
          row: 'c',
          rotation: 0,
          span: 3,
          properties: { ratedCurrent: 0.25 },
        },
        {
          id: 'sw1',
          type: 'switch_spdt',
          label: 'SW1',
          col: 18,
          row: 'c',
          rotation: 0,
          properties: { switchState: 'A' }, // A = safe LED, B = 15Ω overload blows F1
        },
        {
          id: 'r1',
          type: 'resistor',
          label: 'R1',
          col: 18,
          row: 'e',
          rotation: 90,
          span: 1,
          properties: { resistance: 680, wattage: 0.5, powerRating: 0.5 },
        },
        {
          id: 'led1',
          type: 'led',
          label: 'OK',
          col: 18,
          row: 'h',
          rotation: 0,
          span: 2,
          properties: { color: 'green' },
        },
        {
          id: 'r2',
          type: 'resistor',
          label: 'Rload',
          col: 20,
          row: 'd',
          rotation: 0,
          span: 4,
          properties: { resistance: 15, wattage: 1, powerRating: 1 },
        },
        {
          id: 'sw2',
          type: 'switch_spdt',
          label: 'SW2',
          col: 30,
          row: 'c',
          rotation: 0,
          properties: { switchState: 'B' }, // B = open/safe, A = thermal stress R3 + C1 explosion!
        },
        {
          id: 'r3',
          type: 'resistor',
          label: 'Rhot',
          col: 30,
          row: 'e',
          rotation: 90,
          span: 1,
          properties: { resistance: 47, wattage: 0.25, powerRating: 0.25 },
        },
        {
          id: 'c1',
          type: 'capacitor_electrolytic',
          label: 'C1',
          col: 35,
          row: 'd',
          rotation: 0,
          span: 3,
          properties: { capacitance: 100e-6, ratedVoltage: 6.3 },
        },
      ],
      wires: [
        { id: 'w_f1_in', fromHole: 'rail-top-pos-11', toHole: 'c14-a', color: '#EF4444' },
        { id: 'w_f1_sw1', fromHole: 'c17-b', toHole: 'c19-b', color: '#FF5C1A' },
        { id: 'w_led1_k', fromHole: 'c20-j', toHole: 'rail-bot-neg-16', color: '#1E222B' },
        { id: 'w_r2_gnd', fromHole: 'c24-a', toHole: 'rail-top-neg-19', color: '#1E222B' },
        { id: 'w_sw2_vcc', fromHole: 'rail-top-pos-25', toHole: 'c31-a', color: '#EF4444' },
        { id: 'w_r3_gnd', fromHole: 'c30-j', toHole: 'rail-bot-neg-25', color: '#1E222B' },
        { id: 'w_r3_c1', fromHole: 'c30-b', toHole: 'c35-b', color: '#EAB308' },
        { id: 'w_c1_gnd', fromHole: 'c38-a', toHole: 'rail-top-neg-31', color: '#1E222B' },
      ],
    },
  },
];

const rcFilter = EXAMPLE_PRESETS.find((preset) => preset.id === 'rc-lowpass')!;
const filteredRectifier = EXAMPLE_PRESETS.find((preset) => preset.id === 'half-wave-rectifier')!;

const rcStep: CircuitPreset = {
  ...rcFilter,
  id: 'rc-step',
  name: '13. Carga y descarga de un RC',
  category: 'Transitorios',
  description: 'Aplica pulsos de 0 a 5 V a R1 = 1 kΩ y C1 = 10 µF. En CH2, mide cuánto tarda la tensión del condensador en alcanzar el 63% del escalón o caer al 37% durante la descarga (τ ≈ 10 ms).',
  instruments: {
    ...rcFilter.instruments,
    funcGen: { ...rcFilter.instruments.funcGen, waveform: 'square', frequency: 10, amplitude: 2.5, offset: 2.5 },
    oscilloscope: { ...rcFilter.instruments.oscilloscope, timeDiv: 0.01, triggerLevel: 2.5 },
  },
  circuit: {
    ...rcFilter.circuit,
    components: rcFilter.circuit.components.map((part) =>
      part.id === 'c1' ? { ...part, properties: { capacitance: 10e-6 } } : part),
  },
};

const rlStep: CircuitPreset = {
  ...rcStep,
  id: 'rl-step',
  name: '14. Respuesta al escalón de un RL',
  description: 'Aplica pulsos a L1 = 1 H y R1 = 100 Ω. Usa CH2 para obtener corriente con I = V/R. Busca el 63% del valor final aproximadamente 10 ms después del flanco.',
  circuit: {
    ...rcStep.circuit,
    components: rcStep.circuit.components.map((part) => {
      if (part.id === 'r1') {
        return { ...part, id: 'l1', type: 'inductor', label: 'L1', properties: { inductance: 1 } };
      }
      if (part.id === 'c1') {
        return { ...part, id: 'r1', type: 'resistor', label: 'R1', properties: { resistance: 100, powerRating: 0.5 } };
      }
      return part;
    }),
  },
};

const unfilteredRectifier: CircuitPreset = {
  ...filteredRectifier,
  id: 'rectifier-no-filter',
  name: '15. Rectificador sin capacitor',
  description: 'Mide el rizado de salida con Vpp en CH2. Carga el ejemplo 8 con capacitor y compara el mismo canal con los mismos ajustes.',
  circuit: {
    ...filteredRectifier.circuit,
    components: filteredRectifier.circuit.components.filter((part) => part.id !== 'c1'),
    wires: filteredRectifier.circuit.wires.filter((wire) => wire.id !== 'w3'),
  },
};

const counter: CircuitPreset = {
  id: 'counter-74hc74',
  name: '16. Contador binario de 2 bits con 74HC74',
  category: 'Electrónica Digital',
  difficulty: 'Intermedio',
  description: 'Compara el reloj de 40 Hz en D0 con Q0 (D1, 20 Hz) y Q1 (D2, 10 Hz). Al subir el reloj, Q1 Q0 recorre 00, 01, 10 y 11. Mueve SW1 a B para reiniciar y a A para contar.',
  recommendedInstrumentTab: 'logic',
  recommendedDockOpen: true,
  instruments: {
    psu: { voltage: 5, currentLimit: 0.1, enabled: true, autoConnectRails: true },
    funcGen: { waveform: 'square', frequency: 40, amplitude: 2.5, offset: 2.5, enabled: true, dutyCycle: 0.5 },
    oscilloscope: { running: false },
    logicAnalyzer: { enabled: true, sampleRate: 1000, thresholdVoltage: 2.5 },
  },
  probes: {
    ...EMPTY_PROBES,
    logicAnalyzer: { channels: ['c13-j', 'c15-h', 'c16-b', 'c12-b'] },
  },
  circuit: {
    boardSize: '400',
    bridgeSplitRails: true,
    components: [
      { id: 'clock', type: 'func_gen_source', label: 'CLK', col: 4, row: 'c', rotation: 0, span: 2, properties: {} },
      { id: 'counter', type: 'ic_74hc74', label: 'U1', col: 11, row: 'e', rotation: 0, properties: {} },
      { id: 'reset', type: 'switch_spdt', label: 'SW1', col: 4, row: 'h', rotation: 0, properties: { switchState: 'A' } },
      { id: 'r0', type: 'resistor', label: 'R1', col: 20, row: 'h', rotation: 0, span: 3, properties: { resistance: 1000 } },
      { id: 'led0', type: 'led', label: 'Q0', col: 23, row: 'i', rotation: 0, span: 2, properties: { color: 'green' } },
      { id: 'r1', type: 'resistor', label: 'R2', col: 20, row: 'd', rotation: 0, span: 3, properties: { resistance: 1000 } },
      { id: 'led1', type: 'led', label: 'Q1', col: 23, row: 'b', rotation: 0, span: 2, properties: { color: 'blue' } },
    ],
    wires: [
      { id: 'vcc', fromHole: 'rail-top-pos-9', toHole: 'c11-a', color: '#EF4444' },
      { id: 'pre1', fromHole: 'rail-bot-pos-11', toHole: 'c14-j', color: '#EF4444' },
      { id: 'pre2', fromHole: 'rail-top-pos-12', toHole: 'c15-a', color: '#EF4444' },
      { id: 'gnd', fromHole: 'c17-j', toHole: 'rail-bot-neg-14', color: '#1E222B' },
      { id: 'clockGnd', fromHole: 'c6-b', toHole: 'rail-top-neg-5', color: '#1E222B' },
      { id: 'clockOut', fromHole: 'c4-e', toHole: 'c13-g', color: '#14B8A6' },
      { id: 'resetHigh', fromHole: 'rail-bot-pos-3', toHole: 'c4-j', color: '#EF4444' },
      { id: 'resetLow', fromHole: 'c6-j', toHole: 'rail-bot-neg-5', color: '#1E222B' },
      { id: 'clear1', fromHole: 'c5-i', toHole: 'c11-i', color: '#F97316' },
      { id: 'clear2', fromHole: 'c11-g', toHole: 'c12-c', color: '#F97316' },
      { id: 'feedback1', fromHole: 'c16-i', toHole: 'c12-j', color: '#EAB308' },
      { id: 'feedback2', fromHole: 'c17-d', toHole: 'c13-b', color: '#EAB308' },
      { id: 'cascade', fromHole: 'c16-g', toHole: 'c14-d', color: '#F59E0B' },
      { id: 'displayQ0', fromHole: 'c15-i', toHole: 'c20-i', color: '#3B82F6' },
      { id: 'displayQ1', fromHole: 'c16-a', toHole: 'c20-a', color: '#A855F7' },
      { id: 'ledGnd0', fromHole: 'c25-j', toHole: 'rail-bot-neg-20', color: '#1E222B' },
      { id: 'ledGnd1', fromHole: 'c25-a', toHole: 'rail-top-neg-20', color: '#1E222B' },
    ],
  },
};

const ledBasic = EXAMPLE_PRESETS.find(p => p.id === 'led-basic')!;
const seriesAmmeter: CircuitPreset = {
  ...ledBasic,
  id: 'series-ammeter',
  name: '17. Medir corriente en serie',
  description: 'Con la fuente apagada, levanta la pata 1 de R1. Conecta la punta roja al orificio C18 y COM a la pata. Enciende CH1 y lee la corriente del LED.',
  probes: EMPTY_PROBES,
  instruments: {
    ...ledBasic.instruments,
    psu: { ...ledBasic.instruments.psu, enabled: false },
    multimeter: { mode: 'idc', hold: false, rel: false },
  },
  recommendedInstrumentTab: 'multimeter',
  recommendedDockOpen: true,
};

export const CIRCUIT_PRESETS: readonly CircuitPreset[] = [
  ...EXAMPLE_PRESETS, rcStep, rlStep, unfilteredRectifier, counter, seriesAmmeter,
];

export function getPresetById(id: string): CircuitPreset | undefined {
  return CIRCUIT_PRESETS.find((p) => p.id === id);
}
