# ProtoLab — Simulador de Protoboard e Instrumentación Electrónica

Simulador interactivo de circuitos en protoboard con motor eléctrico MNA en tiempo real, física térmica y fallas de componentes, instrumentación de banco integrada, ejecutable nativo AOT con Bun y aplicación Android.

## Características principales

- **Motor de simulación eléctrica (Web Worker + AOT):** análisis nodal modificado (MNA), modelos no lineales, circuitos integrados, física térmica (sobrecalentamiento, fusibles fundidos, explosión por polaridad inversa), respuesta en frecuencia y audio sintetizado (zumbador / continuidad).
- **Catálogo de 33 componentes** en 5 categorías:
  - **Pasivos (8):** resistencia, potenciómetro, condensador cerámico, condensador electrolítico, inductor, LDR, termistor NTC 10k y fusible de vidrio.
  - **Semiconductores y actuadores (10):** LED 5mm, LED RGB, 1N4007, Zener, BJT NPN 2N2222, BJT PNP 2N3906, MOSFET 2N7000, display 7 segmentos, zumbador piezoeléctrico y motor DC.
  - **Control (4):** pulsador táctil, interruptor deslizante SPDT, interruptor DIP ×4 y relé SPDT.
  - **Fuentes (3):** batería DC 9V, fuente de banco y generador de señales.
  - **Circuitos integrados (8):** NE555, LM358, 74HC00, 74HC08, 74HC32, 74HC04, 74HC74 y 74HC86.
- **Banco de instrumentación:** fuente de alimentación con protección CC, multímetro dual (DMM1 / DMM2), osciloscopio, generador de funciones (AWG), analizador lógico y respuesta en frecuencia (Bode).
- **17 circuitos de ejemplo y 7 retos guiados** con validación automática, deshacer/rehacer y recuperación local.
- **Multiplataforma:** web (Bun + React 19 + TypeScript + Zustand), ejecutable independiente AOT (`dist-aot/protolab.exe`) y app Android en Kotlin/WebView (`android/`).

## Requisitos

- [Bun](https://bun.sh/) `1.4+`
- *(Opcional, solo para Android)* JDK 17, Android SDK Platform 36 y Android SDK Build Tools 35.0.0. La app requiere Android 10 (API 29) o posterior.

## Primeros pasos

```bash
# Instalar dependencias
bun install

# Iniciar servidor de desarrollo (http://localhost:3000)
bun run dev
```

## Scripts disponibles

| Comando | Descripción |
| --- | --- |
| `bun run dev` | Servidor de desarrollo con recarga en caliente |
| `bun run build` | Verifica tipos (`bun check`) y genera el bundle de producción en `dist/` |
| `bun run start` | Sirve `dist/` en producción con compresión gzip en memoria. Ejecuta `bun run build` primero |
| `bun test` | Ejecuta la suite de pruebas (motor MNA, referencias ngspice, worker, store y servidor) |
| `bun run compile:aot` | Compila el ejecutable independiente en `dist-aot/protolab.exe` |
| `bun run android:debug` | Construye el frontend y compila el APK de depuración |
| `bun run android:release` | Construye el frontend y compila el APK de release |
| `bun run android:install` | Construye e instala la build de release en un dispositivo conectado |

## Estructura del proyecto

```text
.
├── src/
│   ├── components/
│   │   ├── instruments/   # Fuente, multímetro, osciloscopio, AWG, analizador lógico y Bode
│   │   ├── panels/        # Barra superior, paleta, inspector, retos y paleta de comandos
│   │   └── workbench/     # Protoboard SVG, cables, sondas, overlay en vivo y geometría
│   ├── data/              # Catálogo de componentes, presets y retos
│   ├── engine/            # Motor MNA, compilador AOT, modelos térmicos/ICs y Web Workers
│   ├── platform/          # Puente nativo web/Android
│   ├── store/             # Estado global (Zustand), persistencia y bus de telemetría
│   └── types/             # Definiciones de tipos de circuitos e instrumentos
├── android/               # Proyecto Android (Kotlin + WebView + Gradle Wrapper)
├── build.ts               # Empaquetador de frontend y workers con Bun
├── dev.ts                 # Servidor de desarrollo
└── server.ts              # Servidor de producción y modo AOT embebido
```

## Firma de release para Android (opcional)

Por defecto, `android:release` usa la firma de depuración. Para firmar con un keystore propio, define las cuatro variables de entorno siguientes o configura las propiedades equivalentes en el `gradle.properties` de tu usuario.

- `PROTOLAB_KEYSTORE_PATH`
- `PROTOLAB_KEYSTORE_PASSWORD`
- `PROTOLAB_KEY_ALIAS`
- `PROTOLAB_KEY_PASSWORD`
