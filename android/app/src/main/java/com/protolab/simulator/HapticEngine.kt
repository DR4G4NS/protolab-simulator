package com.protolab.simulator

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

class HapticEngine(context: Context) {
    private companion object {
        // Stable Android vibrator HAL effect ID, absent from the public SDK constants.
        const val TEXTURE_TICK = 21
    }
    @Suppress("DEPRECATION")
    private val motor = if (Build.VERSION.SDK_INT >= 31)
        context.getSystemService(VibratorManager::class.java)?.defaultVibrator
    else context.getSystemService(Vibrator::class.java)

    private val texture by lazy {
        if (Build.VERSION.SDK_INT >= 30 &&
            motor?.areAllEffectsSupported(TEXTURE_TICK) == Vibrator.VIBRATION_EFFECT_SUPPORT_YES)
            TEXTURE_TICK else VibrationEffect.EFFECT_TICK
    }

    fun play(kind: String) {
        val vibrator = motor ?: return
        if (!vibrator.hasVibrator()) return
        val effect = when (kind) {
            "hole-snap" -> VibrationEffect.EFFECT_TICK
            "detent" -> texture
            "click", "relay" -> VibrationEffect.EFFECT_CLICK
            "continuity" -> VibrationEffect.EFFECT_DOUBLE_CLICK
            "fault" -> VibrationEffect.EFFECT_HEAVY_CLICK
            "explosion" -> {
                vibrator.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 26, 12, 18, 9, 16),
                    intArrayOf(0, 255, 0, 130, 0, 55), -1))
                return
            }
            else -> return
        }
        vibrator.vibrate(VibrationEffect.createPredefined(effect))
    }
}
