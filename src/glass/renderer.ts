import { type Apparatus } from "./geometry.ts";
import { STRIDE } from "./grains.ts";
import { PROFILE_SIZE, causticProfile } from "./optics.ts";
import { BEADS, BEAD_VERTEX, BLUR, MOST_STEPS, QUAD, SHAPE, TABLE } from "./shaders.ts";

/** Where the shadow of a point one unit above the table falls: the key light is up and to the left. */
export const LAMP = [0.42, 0.62] as const;

export type Gate = { turn: number; lit: number };

type Program = { program: WebGLProgram; at: (name: string) => WebGLUniformLocation | null };
type Target = { framebuffer: WebGLFramebuffer; textures: WebGLTexture[]; width: number; height: number };

export class GlassRenderer {
  private gl: WebGL2RenderingContext;
  private shape: Program;
  private bead: Program;
  private blur: Program;
  private table: Program;
  private quad: WebGLVertexArrayObject;
  private crowd: WebGLVertexArrayObject;
  private beads: WebGLBuffer;
  private outline: WebGLTexture;
  private caustics: WebGLTexture;
  private traced: Target | null = null;
  private flat: Target | null = null;
  private soft: [Target, Target] | null = null;
  private apparatus: Apparatus | null = null;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) throw new Error("WebGL2 with float targets is not available.");
    this.gl = gl;
    this.shape = this.compile(QUAD, SHAPE);
    this.bead = this.compile(BEAD_VERTEX, BEADS);
    this.blur = this.compile(QUAD, BLUR);
    this.table = this.compile(QUAD, TABLE);

    const corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const corner = () => {
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    };
    this.quad = gl.createVertexArray();
    gl.bindVertexArray(this.quad);
    corner();
    this.crowd = gl.createVertexArray();
    gl.bindVertexArray(this.crowd);
    corner();
    this.beads = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.beads);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, STRIDE * 4, 0);
    gl.vertexAttribDivisor(1, 1);

    this.outline = this.texture(gl.NEAREST);
    this.caustics = this.texture(gl.NEAREST);
  }

  private compile(vertex: string, fragment: string): Program {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "Shader failed to compile.");
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.bindAttribLocation(program, 0, "corner");
    gl.bindAttribLocation(program, 1, "bead");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "Shaders failed to link.");
    const known = new Map<string, WebGLUniformLocation | null>();
    return {
      program,
      at: (name) => {
        if (!known.has(name)) known.set(name, gl.getUniformLocation(program, name));
        return known.get(name)!;
      },
    };
  }

  private texture(filter: number) {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private target(width: number, height: number, layers: number, format: number): Target {
    const { gl } = this;
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    const textures = Array.from({ length: layers }, (_, layer) => {
      const texture = this.texture(gl.LINEAR);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + layer, gl.TEXTURE_2D, texture, 0);
      return texture;
    });
    gl.drawBuffers(textures.map((_, layer) => gl.COLOR_ATTACHMENT0 + layer));
    return { framebuffer, textures, width, height };
  }

  private release(target: Target | null) {
    if (!target) return;
    this.gl.deleteFramebuffer(target.framebuffer);
    for (const texture of target.textures) this.gl.deleteTexture(texture);
  }

  /** Match the backing store to the element. Returns false when nothing changed. */
  resize(width: number, height: number) {
    const { gl } = this;
    const { canvas } = gl;
    if (canvas.width === width && canvas.height === height && this.traced) return false;
    canvas.width = width;
    canvas.height = height;
    for (const target of [this.traced, this.flat, ...(this.soft ?? [])]) this.release(target);
    this.traced = this.target(width, height, 3, gl.RGBA16F);
    this.flat = this.target(width, height, 1, gl.RGBA8);
    const [w, h] = [Math.max(1, width >> 2), Math.max(1, height >> 2)];
    this.soft = [this.target(w, h, 1, gl.RGBA8), this.target(w, h, 1, gl.RGBA8)];
    if (this.apparatus) this.trace(this.apparatus);
    return true;
  }

  private space({ at }: Program, { width, height, axis, orientation }: Apparatus) {
    const { gl } = this;
    gl.uniform2f(at("size"), width, height);
    gl.uniform1f(at("axis"), axis);
    gl.uniform1i(at("down"), orientation === "down" ? 1 : 0);
    gl.uniform2f(at("lamp"), LAMP[0], LAMP[1]);
  }

  private bind(program: Program, name: string, unit: number, texture: WebGLTexture) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(program.at(name), unit);
  }

  private into(target: Target | null) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
    gl.viewport(0, 0, target?.width ?? gl.canvas.width, target?.height ?? gl.canvas.height);
  }

  /** Trace the light through a new shape. */
  trace(apparatus: Apparatus) {
    const { gl, shape } = this;
    const turned = this.apparatus?.orientation !== apparatus.orientation;
    this.apparatus = apparatus;
    if (!this.traced) return;
    const samples = apparatus.radius.length;
    const outline = new Float32Array(samples * 2);
    for (let u = 0; u < samples; u += 1) {
      outline[u * 2] = apparatus.radius[u];
      outline[u * 2 + 1] = apparatus.slope[u];
    }
    gl.bindTexture(gl.TEXTURE_2D, this.outline);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, samples, 1, 0, gl.RG, gl.FLOAT, outline);
    if (turned) {
      const [along, across] = apparatus.orientation === "across" ? LAMP : [LAMP[1], LAMP[0]];
      const rows = [causticProfile(Math.atan(across)), causticProfile(Math.atan(across), 1.8), causticProfile(Math.atan(along), 1.8)];
      const data = new Float32Array(PROFILE_SIZE * 3 * rows.length);
      for (const [row, profile] of rows.entries()) data.set(profile, row * PROFILE_SIZE * 3);
      gl.bindTexture(gl.TEXTURE_2D, this.caustics);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB32F, PROFILE_SIZE, rows.length, 0, gl.RGB, gl.FLOAT, data);
    }
    gl.useProgram(shape.program);
    this.space(shape, apparatus);
    const arms = new Float32Array(MOST_STEPS * 4);
    for (const [index, { arm }] of apparatus.vessels.entries()) if (arm) arms.set([arm.from, arm.to, arm.reach, 1], index * 4);
    gl.uniform4fv(shape.at("arms"), arms);
    gl.uniform1i(shape.at("steps"), apparatus.vessels.length);
    this.bind(shape, "outline", 0, this.outline);
    this.bind(shape, "caustics", 1, this.caustics);
    this.into(this.traced);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  draw(grains: { data: Float32Array; count: number; size: number }, gates: Gate[]) {
    const { gl, apparatus, traced, flat, soft, bead, blur, table } = this;
    if (!apparatus || !traced || !flat || !soft) return;

    this.into(flat);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(bead.program);
    this.space(bead, apparatus);
    gl.uniform1f(bead.at("radius"), grains.size);
    gl.bindVertexArray(this.crowd);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.beads);
    gl.bufferData(gl.ARRAY_BUFFER, grains.data.subarray(0, grains.count * STRIDE), gl.DYNAMIC_DRAW);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, grains.count);
    gl.disable(gl.BLEND);

    gl.bindVertexArray(this.quad);
    gl.useProgram(blur.program);
    let from = flat;
    for (const [pass, reach] of [1, 1, 2, 2].entries()) {
      const to = soft[pass % 2];
      this.into(to);
      this.bind(blur, "source", 0, from.textures[0]);
      gl.uniform2f(blur.at("pace"), pass % 2 ? 0 : reach / to.width, pass % 2 ? reach / to.height : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      from = to;
    }

    this.into(null);
    gl.useProgram(table.program);
    this.space(table, apparatus);
    for (const [unit, name] of ["bend", "light", "shade"].entries()) this.bind(table, name, unit, traced.textures[unit]);
    this.bind(table, "beads", 3, flat.textures[0]);
    this.bind(table, "glow", 4, soft[1].textures[0]);
    const packed = new Float32Array(MOST_STEPS * 4);
    for (const [index, { gate, neck }] of apparatus.vessels.entries()) packed.set([gate, neck, gates[index]?.turn ?? 0, gates[index]?.lit ?? 0], index * 4);
    gl.uniform4fv(table.at("gates"), packed);
    gl.uniform1fv(table.at("plugs"), Float32Array.from({ length: MOST_STEPS }, (_, index) => apparatus.vessels[index]?.plug ?? 0));
    gl.uniform1i(table.at("steps"), apparatus.vessels.length);
    gl.uniform1f(table.at("lens"), apparatus.orientation === "across" ? 78 : 50);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
