#version 300 es
precision highp float;

in vec2 vTextureCoord;
out vec4 fragColor;

uniform sampler2D uDiffuse;

uniform bool  uFogUse;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3  uFogColor;

// the vertex colour: white at 0x90 alpha, or the map's ambient, opaque
uniform vec4  uColor;

void main(void) {
    vec4 textureSample = texture( uDiffuse,  vTextureCoord.st );
    fragColor = vec4(textureSample.rgb * uColor.rgb, uColor.a);

    if (uFogUse) {
        float depth     = gl_FragCoord.z / gl_FragCoord.w;
        float fogFactor = clamp((depth - uFogNear) / max(uFogFar - uFogNear, 0.0001), 0.0, 1.0);
        fragColor    = mix( fragColor, vec4( uFogColor, fragColor.w ), fogFactor );
    }
}
