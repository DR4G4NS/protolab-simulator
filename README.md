# ProtoLab

Simulador interactivo de circuitos en protoboard con instrumentos virtuales de laboratorio. Funciona en navegador, como ejecutable de escritorio con Bun y como app de Android.

## Qué incluye

- **Simulación en tiempo real:** cálculo eléctrico en segundo plano (Web Worker), respuesta en frecuencia, efectos de temperatura/fallas (sobrecalentamiento, fusibles fundidos y polaridad inversa) y sonido para continuidad y zumbador.
- **33 componentes electrónicos:**
  - **Pasivos (8):** resistencia, potenciómetro, condensador cerámico, condensador electrolítico, inductor, LDR, termistor NTC 10k y fusible.
  - **Semiconductores y actuadores (10):** LED 5mm, LED RGB, diodo 1N4007, diodo Zener, transistores 2N2222 / 2N3906 / 2N7000, display de 7 segmentos, zumbador piezoeléctrico y motor DC.
  - **Control (4):** pulsador, interruptor SPDT, interruptor DIP ×4 y relé SPDT.
  - **Fuentes (3):** batería de 9V, fuente de banco y generador de señal.
  - **Circuitos integrados (8):** NE555, LM358, 74HC00, 74HC08, 74HC32, 74HC04, 74HC74 y 74HC86.
- **Instrumentos de banco:** fuente de alimentación, multímetro doble, osciloscopio, generador de funciones, analizador lógico y diagrama de Bode.
- **Práctica:** 17 circuitos de ejemplo, 7 retos guiados, historial de deshacer/rehacer y guardado local automático.

## Requisitos

- [Bun](https://bun.sh/) `1.4+`
- *(Opcional, solo para compilar Android)* JDK 17, Android SDK Platform 36 y Build Tools `35.0.0` (la app funciona desde Android 10 / API 29).

## Cómo ejecutarlo

```bash
bun install
bun run dev
```

La app queda disponible en `http://localhost:3000`.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `bun run dev` | Inicia el servidor de desarrollo con recarga automática |
| `bun run build` | Revisa tipos y genera la versión de producción en `dist/` |
| `bun run start` | Sirve `dist/` en local (ejecuta `bun run build` antes) |
| `bun test` | Corre todas las pruebas del simulador, store y servidor |
| `bun run compile:aot` | Genera el ejecutable independiente en `dist-aot/protolab.exe` |
| `bun run android:debug` | Compila el frontend y genera el APK de prueba |
| `bun run android:release` | Compila el frontend y genera el APK de release |
| `bun run android:install` | Compila e instala la versión de release en un dispositivo Android |

## Estructura

```text
.
├── src/
│   ├── components/
│   │   ├── instruments/   # Fuente, multímetro, osciloscopio, generador, analizador y Bode
│   │   ├── panels/        # Barra superior, paleta de componentes, inspector y retos
│   │   └── workbench/     # Protoboard, cables, sondas y vista en vivo
│   ├── data/              # Catálogo de componentes, ejemplos y retos
│   ├── engine/            # Motor de simulación eléctrica, térmica y Web Workers
│   ├── platform/          # Integración entre web y Android
│   ├── store/             # Estado de la aplicación y guardado local
│   └── types/             # Tipos de datos de circuitos e instrumentos
├── android/               # Proyecto Android (Kotlin + WebView)
├── build.ts               # Script de compilación web
├── dev.ts                 # Servidor de desarrollo
└── server.ts              # Servidor de producción y modo ejecutable
```

## Firma para Android (opcional)

`android:release` usa firma de depuración por defecto. Si quieres firmar con tu propio keystore, configura estas cuatro variables de entorno (o propiedades en tu `gradle.properties` de usuario):

- `PROTOLAB_KEYSTORE_PATH`
- `PROTOLAB_KEYSTORE_PASSWORD`
- `PROTOLAB_KEY_ALIAS`
- `PROTOLAB_KEY_PASSWORD`
