import { PracticeChallenge } from '../types/circuit';

export const PRACTICE_CHALLENGES: readonly PracticeChallenge[] = [
  // ==========================================================================
  // Reto 1: Enciende el LED sin quemarlo (corriente óptima 8–22 mA)
  // ==========================================================================
  {
    id: 'challenge-led-safe',
    title: 'Enciende el LED sin quemarlo',
    difficulty: 'Básico',
    category: 'Ley de Ohm',
    description:
      'Construye o ajusta un circuito LED alimentado por la fuente de banco de forma que ilumine con buena intensidad sin superar su límite seguro de corriente.',
    objective: 'Logra que al menos un LED brille con una corriente entre 8 mA y 22 mA en estado OK.',
    starterPresetId: 'led-basic',
    prepareStarter: (circuit) => {
      const resistor = circuit.components.find((part) => part.type === 'resistor');
      if (resistor) resistor.properties.resistance = 1000;
    },
    evaluate: (result, circuit) => {
      const leds = circuit.components.filter((c) => c.type === 'led');
      if (leds.length === 0) {
        return {
          passed: false,
          progress: 0,
          hint: 'Coloca un diodo LED en la protoboard junto a una resistencia limitadora.',
        };
      }
      for (const led of leds) {
        const t = result.componentTelemetry[led.id];
        if (!t) continue;
        const ma = Math.abs(t.current) * 1000;
        if (t.status === 'burned') {
          return {
            passed: false,
            progress: 25,
            hint: `El ${led.label} se quemó por sobrecorriente. Aumenta el valor de la resistencia (p. ej. 220 Ω–330 Ω) y reinicia el componente.`,
          };
        }
        if (ma >= 8 && ma <= 22 && t.status === 'ok') {
          return {
            passed: true,
            progress: 100,
            hint: `¡Excelente! ${led.label} opera de forma segura a ${ma.toFixed(1)} mA.`,
          };
        }
        if (ma > 22) {
          return {
            passed: false,
            progress: 65,
            hint: `Corriente algo alta (${ma.toFixed(1)} mA). Sube ligeramente la resistencia o baja el voltaje para quedar bajo 22 mA.`,
          };
        }
        if (ma > 0.5) {
          return {
            passed: false,
            progress: 50,
            hint: `El LED recibe poca corriente (${ma.toFixed(1)} mA). Reduce un poco la resistencia para alcanzar 8–22 mA.`,
          };
        }
      }
      return {
        passed: false,
        progress: 20,
        hint: 'Enciende la simulación y la Fuente de Alimentación; revisa la polaridad del LED (Ánodo al +).',
      };
    },
  },

  // ==========================================================================
  // Reto 2: Divisor de voltaje de 2.50 V exactos
  // ==========================================================================
  {
    id: 'challenge-divider-2v5',
    title: 'Calibra un divisor a 2.50 V exactos',
    difficulty: 'Básico',
    category: 'Divisores y Medición',
    description:
      'Usa el potenciómetro (o dos resistencias iguales) y el Multímetro Digital en modo V DC para obtener una tensión de referencia precisa de 2.50 V (±0.15 V).',
    objective: 'Mide entre 2.35 V y 2.65 V DC en el Multímetro Digital con la simulación activa.',
    starterPresetId: 'voltage-divider',
    prepareStarter: (circuit) => {
      const pot = circuit.components.find((part) => part.type === 'potentiometer');
      if (pot) pot.properties.wiper = 0.2;
    },
    evaluate: (result, _circuit, instruments, probes) => {
      if (!probes.multimeter.redHole || !probes.multimeter.blackHole) {
        return {
          passed: false,
          progress: 15,
          hint: 'Conecta ambas puntas del multímetro (Roja + y Negra COM) en la protoboard.',
        };
      }
      if (instruments.multimeter.mode !== 'vdc') {
        return {
          passed: false,
          progress: 40,
          hint: 'Cambia el selector del Multímetro Digital al modo V DC.',
        };
      }
      const v = result.multimeterReading.value;
      if (v === null || !Number.isFinite(v)) {
        return {
          passed: false,
          progress: 30,
          hint: 'Ejecuta la simulación para leer el voltaje del divisor.',
        };
      }
      const err = Math.abs(v - 2.5);
      if (err <= 0.15) {
        return {
          passed: true,
          progress: 100,
          hint: `¡Precisión de laboratorio! Lectura calibrada en ${v.toFixed(2)} V DC.`,
        };
      }
      const prog = Math.max(25, Math.min(90, Math.round(100 - err * 25)));
      return {
        passed: false,
        progress: prog,
        hint: `Lectura actual: ${v.toFixed(2)} V. Ajusta el potenciómetro (o la fuente) hasta acercarte a 2.50 V.`,
      };
    },
  },

  // ==========================================================================
  // Reto 3: Oscilador NE555 activo en el Osciloscopio
  // ==========================================================================
  {
    id: 'challenge-ne555-osc',
    title: 'Oscilador NE555 en marcha',
    difficulty: 'Intermedio',
    category: 'Temporizadores',
    description:
      'Pon en funcionamiento un temporizador NE555 en modo astable y captura su señal de salida en el canal CH1 del Osciloscopio.',
    objective: 'Detecta una oscilación estable en CH1 (Vpp ≥ 2.5 V y frecuencia entre 1 Hz y 500 Hz) con un NE555 en placa.',
    starterPresetId: 'ne555-astable',
    prepareStarter: (_circuit, _instruments, probes) => { probes.oscilloscope.ch1Hole = null; },
    evaluate: (result, circuit) => {
      const has555 = circuit.components.some((c) => c.type === 'ic_555');
      if (!has555) {
        return {
          passed: false,
          progress: 0,
          hint: 'Agrega un circuito integrado NE555 sobre el canal central de la protoboard.',
        };
      }
      const s1 = result.scopeBuffer.stats.ch1;
      if (s1.vpp >= 2.5 && s1.freq !== null && s1.freq >= 1 && s1.freq <= 500) {
        return {
          passed: true,
          progress: 100,
          hint: `¡Oscilación capturada! Salida NE555 activa a ${s1.freq.toFixed(1)} Hz (${s1.vpp.toFixed(2)} Vpp).`,
        };
      }
      if (s1.vpp >= 1.5) {
        return {
          passed: false,
          progress: 65,
          hint: `Se detecta actividad (${s1.vpp.toFixed(2)} Vpp), deja correr la simulación unos instantes para estabilizar la lectura de frecuencia en CH1.`,
        };
      }
      return {
        passed: false,
        progress: 30,
        hint: 'Conecta la punta CH1 del osciloscopio al Pin 3 (OUT) del NE555 y activa la simulación.',
      };
    },
  },

  // ==========================================================================
  // Reto 4: Filtro RC atenuando señal AC
  // ==========================================================================
  {
    id: 'challenge-rc-filter',
    title: 'Filtro pasa-bajas RC en acción',
    difficulty: 'Intermedio',
    category: 'Señales AC',
    description:
      'Aplica una señal senoidal con el Generador de Funciones a un filtro RC y mide simultáneamente entrada (CH1) y salida filtrada (CH2) comprobando una atenuación real.',
    objective: 'Logra que la amplitud Vpp de salida (CH2) esté entre el 15% y el 85% de la entrada (CH1 ≥ 2 Vpp).',
    starterPresetId: 'rc-lowpass',
    prepareStarter: (_circuit, instruments) => { instruments.funcGen.enabled = false; },
    evaluate: (result, circuit, instruments) => {
      const hasR = circuit.components.some((c) => c.type === 'resistor');
      const hasC = circuit.components.some(
        (c) => c.type === 'capacitor_ceramic' || c.type === 'capacitor_electrolytic',
      );
      if (!hasR || !hasC) {
        return {
          passed: false,
          progress: 10,
          hint: 'Necesitas al menos una resistencia y un condensador formando la red RC.',
        };
      }
      if (!instruments.funcGen.enabled) {
        return {
          passed: false,
          progress: 25,
          hint: 'Enciende el Generador de Funciones (AWG) para inyectar señal AC.',
        };
      }
      const v1 = result.scopeBuffer.stats.ch1.vpp;
      const v2 = result.scopeBuffer.stats.ch2.vpp;
      if (v1 < 2.0) {
        return {
          passed: false,
          progress: 40,
          hint: 'Conecta CH1 a la entrada del filtro y asegúrate de tener al menos 2 Vpp de señal.',
        };
      }
      const ratio = v2 / v1;
      if (ratio >= 0.15 && ratio <= 0.85) {
        return {
          passed: true,
          progress: 100,
          hint: `¡Filtro verificado! Atenuación del ${((1 - ratio) * 100).toFixed(0)}% (CH1: ${v1.toFixed(2)} Vpp → CH2: ${v2.toFixed(2)} Vpp).`,
        };
      }
      return {
        passed: false,
        progress: 65,
        hint: `Relación actual CH2/CH1 = ${(ratio * 100).toFixed(0)}%. Ajusta la frecuencia del Generador cerca de fc = 1/(2πRC) para ver la atenuación.`,
      };
    },
  },

  // ==========================================================================
  // Reto 5: Compuerta lógica NAND en estado BAJO (A=1, B=1)
  // ==========================================================================
  {
    id: 'challenge-nand-truth',
    title: 'Verifica la tabla de verdad NAND (1 · 1 → 0)',
    difficulty: 'Intermedio',
    category: 'Electrónica Digital',
    description:
      'En el circuito 74HC00, activa AMBAS entradas A y B en ALTO (1) usando el DIP switch para comprobar que la salida NAND pasa a BAJO (0) y la salida AND se enciende.',
    objective: 'Pon D0=H, D1=H y verifica D2=L (NAND=0) en el Analizador Lógico.',
    starterPresetId: 'logic-74hc00',
    evaluate: (result, circuit) => {
      const hasNand = circuit.components.some((c) => c.type === 'ic_74hc00');
      if (!hasNand) {
        return {
          passed: false,
          progress: 0,
          hint: 'Carga el circuito 74HC00 o coloca un integrado 74HC00 en la protoboard.',
        };
      }
      const [d0, d1, d2] = result.logicBuffer.states;
      if (d0 === 'H' && d1 === 'H' && d2 === 'L') {
        return {
          passed: true,
          progress: 100,
          hint: '¡Tabla de verdad confirmada! Con A=1 y B=1, la compuerta NAND entrega 0 lógico.',
        };
      }
      return {
        passed: false,
        progress: d0 === 'H' || d1 === 'H' ? 55 : 25,
        hint: `Estado actual D0=${d0}, D1=${d1}, D2(NAND)=${d2}. Haz clic en los interruptores 1 y 2 del DIP switch para poner A=HIGH y B=HIGH.`,
      };
    },
  },

  // ==========================================================================
  // Reto 6: Regulación estable con Diodo Zener
  // ==========================================================================
  {
    id: 'challenge-zener-5v1',
    title: 'Regulación Zener a 5.1 V desde 12 V',
    difficulty: 'Avanzado',
    category: 'Fuentes y Potencia',
    description:
      'Regula una alimentación de entrada mayor a 9 V hasta ~5.1 V estables en la resistencia de carga mediante un diodo Zener en polarización inversa.',
    objective: 'Con PSU ≥ 9 V, obtén entre 4.8 V y 5.4 V medidos en el Multímetro a través de un diodo Zener.',
    starterPresetId: 'zener-regulator',
    prepareStarter: (_circuit, instruments) => { instruments.psu.voltage = 5; },
    evaluate: (result, circuit, instruments) => {
      const hasZener = circuit.components.some((c) => c.type === 'zener');
      if (!hasZener) {
        return {
          passed: false,
          progress: 0,
          hint: 'Coloca un diodo Zener de 5.1 V en polarización inversa en paralelo con la carga.',
        };
      }
      if (!instruments.psu.enabled || instruments.psu.voltage < 9) {
        return {
          passed: false,
          progress: 30,
          hint: 'Configura la Fuente de Alimentación en al menos 9 V (p. ej. 12 V) y actívala.',
        };
      }
      const v = result.multimeterReading.value;
      if (v !== null && v >= 4.8 && v <= 5.4) {
        return {
          passed: true,
          progress: 100,
          hint: `¡Regulación perfecta! De ${instruments.psu.voltage.toFixed(1)} V de entrada a ${v.toFixed(2)} V regulados por Zener.`,
        };
      }
      return {
        passed: false,
        progress: 55,
        hint: `Lectura actual: ${v !== null ? `${v.toFixed(2)} V` : '—'}. Asegúrate de que el Zener esté en polarización inversa (banda hacia +V) y el multímetro mida la salida.`,
      };
    },
  },
  {
    id: 'challenge-binary-counter',
    title: 'Cuenta cuatro pulsos con el 74HC74',
    difficulty: 'Intermedio',
    category: 'Electrónica Digital',
    description: 'El contador arranca con el reloj apagado. Abre Generador, enciéndelo y vuelve al Analizador Lógico. Usa SW1 en B para poner Q0 y Q1 a cero y en A para contar.',
    objective: 'Captura un ciclo completo. Q1 Q0 debe avanzar 00 → 01 → 10 → 11 → 00 al subir el reloj.',
    starterPresetId: 'counter-74hc74',
    prepareStarter: (_circuit, instruments) => { instruments.funcGen.enabled = false; },
    evaluate: (result, circuit, instruments, probes) => {
      if (!circuit.components.some((part) => part.type === 'ic_74hc74') ||
          !probes.logicAnalyzer.channels.slice(0, 3).every(Boolean)) {
        return { passed: false, progress: 15, hint: 'Conecta D0 al reloj, D1 a Q0 y D2 a Q1.' };
      }
      if (!instruments.funcGen.enabled || !instruments.logicAnalyzer.enabled) {
        return { passed: false, progress: 30, hint: 'Activa el generador y la captura del analizador.' };
      }
      if (result.logicBuffer.status === 'undersampled') {
        return { passed: false, progress: 45, hint: 'Aumenta el muestreo o reduce la frecuencia del reloj.' };
      }
      const [clock, q0, q1] = result.logicBuffer.channels;
      let previousCount: number | undefined;
      let advances = 0;
      for (let i = 1; i < clock.length; i++) {
        if (clock[i - 1] !== 0 || clock[i] !== 1) continue;
        const count = q0[i] + 2 * q1[i];
        advances = previousCount !== undefined && count === (previousCount + 1) % 4 ? advances + 1 : 0;
        previousCount = count;
        if (advances >= 4) {
          return { passed: true, progress: 100, hint: 'Ciclo completo. Q0 divide el reloj entre 2 y Q1 entre 4.' };
        }
      }
      return { passed: false, progress: 55, hint: 'Deja SW1 en A y espera varios flancos. En B, ambas salidas quedan en 0.' };
    },
  },
];
