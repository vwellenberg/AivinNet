/**
 * A recording 2D context: every drawing call is logged with the state it ran in (alpha,
 * fill, stroke, font), so a test can ask what was painted, in what order and how.
 * `measureText` is 0.5 × the font's pixel size × the characters, as in fixtures.ts.
 */

export interface Op {
    op: string
    args: unknown[]
    alpha: number
    fill: string
    stroke: string
    font: string
}

interface State {
    alpha: number
    fill: string
    stroke: string
    font: string
    lineWidth: number
}

export function makeCanvasContext() {
    const ops: Op[] = []
    let state: State = { alpha: 1, fill: '#000000', stroke: '#000000', font: '16px sans-serif', lineWidth: 1 }
    const stack: State[] = []
    const draw = (op: string, ...args: unknown[]) => {
        ops.push({ op, args, alpha: state.alpha, fill: state.fill, stroke: state.stroke, font: state.font })
    }
    const noop = () => undefined

    const ctx = {
        get globalAlpha() {
            return state.alpha
        },
        set globalAlpha(v: number) {
            state.alpha = v
        },
        get fillStyle() {
            return state.fill
        },
        set fillStyle(v: string) {
            state.fill = v
        },
        get strokeStyle() {
            return state.stroke
        },
        set strokeStyle(v: string) {
            state.stroke = v
        },
        get font() {
            return state.font
        },
        set font(v: string) {
            state.font = v
        },
        get lineWidth() {
            return state.lineWidth
        },
        set lineWidth(v: number) {
            state.lineWidth = v
        },
        textAlign: 'left' as string,
        textBaseline: 'alphabetic' as string,
        lineCap: 'butt' as string,
        lineJoin: 'miter' as string,
        save() {
            stack.push({ ...state })
        },
        restore() {
            state = stack.pop() ?? state
        },
        measureText(text: string) {
            const px = Number(/(\d+)px/.exec(state.font)?.[1] ?? 16)
            return { width: 0.5 * px * [...text].length }
        },
        fillRect: (...a: unknown[]) => draw('fillRect', ...a),
        strokeRect: (...a: unknown[]) => draw('strokeRect', ...a),
        fillText: (...a: unknown[]) => draw('fillText', ...a),
        drawImage: (...a: unknown[]) => draw('drawImage', ...a),
        fill: (...a: unknown[]) => draw('fill', ...a),
        stroke: (...a: unknown[]) => draw('stroke', ...a),
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        arcTo: noop,
        arc: noop,
        translate: noop,
        rotate: noop,
        scale: noop,
    }
    return { ctx: ctx as unknown as CanvasRenderingContext2D, ops }
}

/** Path2D stand-in: keeps the SVG path string it was built from. */
export class FakePath2D {
    constructor(public d: string) {}
}
