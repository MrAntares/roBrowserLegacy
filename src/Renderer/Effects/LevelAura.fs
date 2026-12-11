#version 300 es

precision highp float;

in vec2 vTextureCoord;
out vec4 fragColor;

uniform sampler2D uDiffuse;
uniform vec4 uColor;

uniform bool  uFogUse;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3  uFogColor;

void main(void) {
	vec4 textureSample = texture(uDiffuse, vTextureCoord.st);
	// Additive RO effect textures may store intensity in RGB with zero alpha (32-bit TGA)
	// or use a black background with alpha 1.0 (24-bit TGA/BMP).
	float lum = max(textureSample.r, max(textureSample.g, textureSample.b));
	float alpha = textureSample.a > 0.004 ? textureSample.a : lum;

	if (alpha < 0.01 || lum < 0.01) {
		discard;
	}

	fragColor = vec4(textureSample.rgb, alpha) * uColor;

	if (uFogUse) {
		float depth     = gl_FragCoord.z / gl_FragCoord.w;
		float fogFactor = clamp((depth - uFogNear) / max(uFogFar - uFogNear, 0.0001), 0.0, 1.0);
		fragColor       = mix(fragColor, vec4(uFogColor, fragColor.w), fogFactor);
	}
}
