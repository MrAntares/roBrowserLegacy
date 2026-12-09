#version 300 es
precision highp float;

in vec2 vTextureCoord;
out vec4 fragColor;
uniform sampler2D uDiffuse;

uniform bool  uFogUse;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3  uFogColor;

void main(void) {
    
    vec4 textureSample = texture( uDiffuse, vTextureCoord.st);
    
    if (textureSample.a == 0.0) {
        discard;
    }
    
    fragColor = textureSample;

    if (uFogUse) {
        float depth     = gl_FragCoord.z / gl_FragCoord.w;
        float fogFactor = clamp((depth - uFogNear) / max(uFogFar - uFogNear, 0.0001), 0.0, 1.0);
        fragColor    = mix( fragColor, vec4( uFogColor, fragColor.w ), fogFactor );
    }
}