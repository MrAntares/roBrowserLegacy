#version 300 es
precision highp float;

in vec2 vTextureCoord;
in float vAlpha;
out vec4 fragColor;

uniform sampler2D uDiffuse;
uniform vec3 uColor;
uniform bool uKeyBlack;

uniform bool  uFogUse;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3  uFogColor;

void main(void) {
    if (vAlpha <= 0.0) {
        discard;
    }

    vec4 textureSample = texture(uDiffuse, vTextureCoord.st);

    if (textureSample.a == 0.0) {
        discard;
    }

    if (uKeyBlack && textureSample.r < 0.1 && textureSample.g < 0.1 && textureSample.b < 0.1) {
        discard;
    }

    fragColor = vec4(textureSample.rgb * uColor, textureSample.a * vAlpha);

    if (uFogUse) {
        float depth     = gl_FragCoord.z / gl_FragCoord.w;
        float fogFactor = smoothstep(uFogNear, uFogFar, depth);
        fragColor       = mix(fragColor, vec4(uFogColor, fragColor.w), fogFactor);
    }
}
