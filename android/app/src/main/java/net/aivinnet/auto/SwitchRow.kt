package net.aivinnet.auto

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.util.AttributeSet
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.LinearLayout
import android.widget.Switch
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat

/**
 * A row that is one switch: a name, a line below it and a [CandySwitch]. The whole row can be tapped, and TalkBack
 * reads it as one switch instead of two texts and an unnamed control.
 */
class SwitchRow @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : LinearLayout(context, attrs) {

    private val title: TextView
    private val status: TextView
    private val switch: CandySwitch

    /** A hairline above, for a row that follows another one. */
    var hasLine = false
        set(value) {
            if (field != value) invalidate()
            field = value
        }
    private val line = Paint().apply { color = ContextCompat.getColor(context, R.color.aivin_line) }

    /** Called after a tap, not after [show]. */
    var onToggle: ((on: Boolean) -> Unit)? = null

    var isOn: Boolean = false
        private set(value) {
            field = value
            switch.isOn = value
            // Read out by itself when it changes, unlike the checked state of a view that is not a CompoundButton.
            ViewCompat.setStateDescription(this, context.getString(if (value) R.string.switch_on else R.string.switch_off))
        }

    init {
        orientation = HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        // The layout can ask for less with android:minHeight.
        if (minimumHeight == 0) minimumHeight = resources.getDimensionPixelSize(R.dimen.row_height)
        isClickable = true
        isFocusable = true
        setBackgroundResource(R.drawable.bg_row)
        LayoutInflater.from(context).inflate(R.layout.view_switch_row, this)
        title = findViewById(R.id.rowTitle)
        status = findViewById(R.id.rowStatus)
        switch = findViewById(R.id.rowSwitch)
        isOn = false
    }

    /** [statusText] is empty for a row with a name only. Texts that stay the same cost no new layout. */
    fun show(name: String, statusText: String, on: Boolean) {
        title.setTextIfChanged(name)
        status.setTextIfChanged(statusText)
        status.visibility = if (statusText.isEmpty()) View.GONE else View.VISIBLE
        if (on != isOn) isOn = on
    }

    override fun dispatchDraw(canvas: Canvas) {
        super.dispatchDraw(canvas)
        if (hasLine) canvas.drawRect(0f, 0f, width.toFloat(), resources.displayMetrics.density, line)
    }

    override fun performClick(): Boolean {
        isOn = !isOn
        onToggle?.invoke(isOn)
        super.performClick()
        return true
    }

    override fun getAccessibilityClassName(): CharSequence = Switch::class.java.name

    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        AccessibilityNodeInfoCompat.wrap(info).apply {
            isCheckable = true
            isChecked = isOn
        }
    }
}

/**
 * The web client's switch (Switch.vue): a framed track with a hard shadow, yellow with sprinkles when on, and a
 * white knob. Only a picture: [SwitchRow] takes the taps.
 */
class CandySwitch @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : View(context, attrs) {

    private val density = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.ROUND }
    private val box = RectF()

    /** 0 off, 1 on. Only the knob travels; the colour changes at once, like every colour in this design. */
    private var position = 0f
    private var animator: ValueAnimator? = null

    var isOn: Boolean = false
        set(value) {
            if (field == value) return
            field = value
            val target = if (value) 1f else 0f
            animator?.cancel()
            if (isLaidOut && isShown) {
                animator = ValueAnimator.ofFloat(position, target).apply {
                    duration = TRAVEL_MS
                    addUpdateListener {
                        position = it.animatedValue as Float
                        invalidate()
                    }
                    start()
                }
            } else {
                position = target
            }
            invalidate()
        }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
        setMeasuredDimension(dp(WIDTH + SHADOW).toInt(), dp(HEIGHT + SHADOW).toInt())

    override fun onDraw(canvas: Canvas) {
        val radius = dp(HEIGHT / 2)
        fill(R.color.aivin_ink)
        box.set(dp(SHADOW), dp(SHADOW), dp(WIDTH + SHADOW), dp(HEIGHT + SHADOW))
        canvas.drawRoundRect(box, radius, radius, paint)

        val inset = dp(FRAME / 2)
        box.set(inset, inset, dp(WIDTH) - inset, dp(HEIGHT) - inset)
        fill(if (isOn) R.color.aivin_yellow else R.color.aivin_field)
        canvas.drawRoundRect(box, radius - inset, radius - inset, paint)
        if (isOn) {
            stroke(R.color.aivin_sprinkle, 1.8f)
            for (line in SPRINKLES) canvas.drawLine(dp(line[0]), dp(line[1]), dp(line[2]), dp(line[3]), paint)
        }
        stroke(if (isOn) R.color.aivin_ink else R.color.aivin_line, FRAME)
        canvas.drawRoundRect(box, radius - inset, radius - inset, paint)

        val x = dp(KNOB_OFF + (WIDTH - 2 * KNOB_OFF) * position)
        fill(R.color.aivin_knob)
        canvas.drawCircle(x, dp(HEIGHT / 2), dp(KNOB_RADIUS), paint)
        stroke(R.color.aivin_ink, KNOB_RING)
        canvas.drawCircle(x, dp(HEIGHT / 2), dp(KNOB_RADIUS - KNOB_RING / 2), paint)
    }

    private fun fill(color: Int) {
        paint.style = Paint.Style.FILL
        paint.color = ContextCompat.getColor(context, color)
    }

    private fun stroke(color: Int, width: Float) {
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = dp(width)
        paint.color = ContextCompat.getColor(context, color)
    }

    private fun dp(value: Float): Float = value * density

    private companion object {
        const val TRAVEL_MS = 140L

        // Sizes in dp, from Switch.vue.
        const val WIDTH = 52f
        const val HEIGHT = 30f
        const val SHADOW = 3f
        const val FRAME = 3f
        const val KNOB_RADIUS = 9f
        const val KNOB_RING = 2f
        const val KNOB_OFF = 15f

        /** On the part of the track the knob has left. */
        val SPRINKLES = listOf(
            floatArrayOf(8f, 13f, 12f, 11f),
            floatArrayOf(17f, 7f, 21f, 9.5f),
            floatArrayOf(14f, 22f, 18.5f, 20f),
            floatArrayOf(23f, 17f, 26f, 14f),
        )
    }
}

/** Sets a text only when it is another one: setting the same one again costs a layout of the whole screen. */
internal fun TextView.setTextIfChanged(value: CharSequence) {
    if (!text.contentEquals(value)) text = value
}
