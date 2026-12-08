#version 300 es
#pragma vscode_glsllint_stage : frag
precision highp float;

in vec2 vTextureCoord;
out vec4 fragColor;

uniform sampler2D uDiffuse;
uniform float uAlpha;

uniform bool  uFogUse;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3  uFogColor;

void main(void) {
    vec4 textureSample = texture( uDiffuse,  vTextureCoord.st );

    if (textureSample.a == 0.0) {
        discard;
    }

    if (textureSample.r < 0.1 || textureSample.g < 0.1 || textureSample.b < 0.1) {
        discard;
    }

    fragColor = vec4(textureSample.rgb, textureSample.a * uAlpha);

    if (uFogUse) {
        float depth     = gl_FragCoord.z / gl_FragCoord.w;
        float fogFactor = clamp((depth - uFogNear) / max(uFogFar - uFogNear, 0.0001), 0.0, 1.0);
        fragColor    = mix( fragColor, vec4( uFogColor, fragColor.w ), fogFactor );
    }
}