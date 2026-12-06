#version 300 es
precision highp float;

in vec3 aPosition;
in vec2 aTextureCoord;
in float aAlpha;

out vec2 vTextureCoord;
out float vAlpha;

uniform mat4 uModelViewMat;
uniform mat4 uProjectionMat;

void main(void) {
    gl_Position   = uProjectionMat * uModelViewMat * vec4(aPosition, 1.0);
    vTextureCoord = aTextureCoord;
    vAlpha        = aAlpha;
}
