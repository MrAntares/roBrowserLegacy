/**
 * @module Renderer/Effects/RagEffect/UiOverlay
 *
 * The client draws its windows into the same render queues as its effects (UIWindowMgr::DrawWindows, then
 * CRenderer::Draw), so an effect a window carries (CEZ2STRParticle::m_attachToWindow: the rune tablet's
 * flashes) and the screen dimming behind it lie over the windows. roBrowser's windows are HTML over the
 * WebGL canvas, so those primitives are drawn into a framebuffer of their own (PrimRenderQueue.flushOverUI)
 * and shown here, on a canvas over the windows that lets the mouse through.
 *
 * The framebuffer holds premultiplied colour and coverage (see PrimRenderQueue's overlay blend), which this
 * canvas (premultipliedAlpha) hands the page as it is: the page beneath becomes color + (1 - alpha) * page.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

const VERTEX_SHADER = `
attribute vec2 aPosition;
varying vec2 vTextureCoord;
void main(void) {
	vTextureCoord = aPosition * 0.5 + 0.5;
	gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `
precision mediump float;
uniform sampler2D uImage;
varying vec2 vTextureCoord;
void main(void) {
	gl_FragColor = texture2D(uImage, vTextureCoord);
}`;

/** the framebuffer the over-the-windows primitives are drawn into, on the game's context */
let _target = null;
/** the canvas over the windows and its own context */
let _canvas = null;
let _overlayGl = null;
let _overlayTexture = null;
let _pixels = new Uint8Array(0);
let _shown = false;

/**
 * The framebuffer, as large as the game's drawing buffer
 *
 * @param {WebGL2RenderingContext} gl the game's context
 * @return {object} { framebuffer, width, height }
 */
export function overlayTarget(gl) {
	const width = gl.drawingBufferWidth;
	const height = gl.drawingBufferHeight;
	if (_target && _target.gl !== gl) {
		_target = null;
	}
	if (!_target) {
		const texture = gl.createTexture();
		const framebuffer = gl.createFramebuffer();
		_target = { gl, texture, framebuffer, width: 0, height: 0 };
	}
	if (_target.width !== width || _target.height !== height) {
		gl.bindTexture(gl.TEXTURE_2D, _target.texture);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.bindFramebuffer(gl.FRAMEBUFFER, _target.framebuffer);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, _target.texture, 0);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		_target.width = width;
		_target.height = height;
	}
	return _target;
}

/** the canvas over the windows, made once */
function overlayCanvas() {
	if (_canvas) {
		return _canvas;
	}
	_canvas = document.createElement('canvas');
	_canvas.id = 'effect-ui-overlay';
	Object.assign(_canvas.style, {
		position: 'fixed',
		pointerEvents: 'none',
		zIndex: '2147483000',
		display: 'none'
	});
	document.body.appendChild(_canvas);
	const gl = _canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
	if (!gl) {
		return _canvas;
	}
	const compile = (type, source) => {
		const shader = gl.createShader(type);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		return shader;
	};
	const program = gl.createProgram();
	gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
	gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
	gl.linkProgram(program);
	gl.useProgram(program);
	const buffer = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
	const position = gl.getAttribLocation(program, 'aPosition');
	gl.enableVertexAttribArray(position);
	gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
	_overlayTexture = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, _overlayTexture);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
	gl.uniform1i(gl.getUniformLocation(program, 'uImage'), 0);
	_overlayGl = gl;
	return _canvas;
}

/**
 * Show what was drawn into the framebuffer over the windows, placed over the game's canvas. readPixels
 * gives the rows bottom first, as the texture coordinates of the quad read them.
 *
 * @param {WebGL2RenderingContext} gl the game's context, with the framebuffer bound
 */
export function presentOverlay(gl) {
	const canvas = overlayCanvas();
	if (!_overlayGl || !_target) {
		return;
	}
	const { width, height } = _target;
	if (_pixels.length !== width * height * 4) {
		_pixels = new Uint8Array(width * height * 4);
	}
	gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, _pixels);

	const rect = gl.canvas.getBoundingClientRect();
	const style = canvas.style;
	style.left = rect.left + 'px';
	style.top = rect.top + 'px';
	style.width = rect.width + 'px';
	style.height = rect.height + 'px';
	style.display = 'block';
	if (canvas.width !== width || canvas.height !== height) {
		canvas.width = width;
		canvas.height = height;
	}
	const overlay = _overlayGl;
	overlay.viewport(0, 0, width, height);
	overlay.bindTexture(overlay.TEXTURE_2D, _overlayTexture);
	overlay.texImage2D(
		overlay.TEXTURE_2D,
		0,
		overlay.RGBA,
		width,
		height,
		0,
		overlay.RGBA,
		overlay.UNSIGNED_BYTE,
		_pixels
	);
	overlay.drawArrays(overlay.TRIANGLE_STRIP, 0, 4);
	_shown = true;
}

/** Nothing over the windows this frame */
export function hideOverlay() {
	if (_shown && _canvas) {
		_canvas.style.display = 'none';
		_shown = false;
	}
}
