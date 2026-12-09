#version 300 es
precision highp float;

in vec3 aPosition;
in vec2 aOffset;
in vec2 aTextureCoord;
in vec4 aColor;

out vec2 vTextureCoord;
out vec4 vColor;

uniform mat4 uModelViewMat;
uniform mat4 uProjectionMat;

void main(void) {
    vec4 viewCenter = uModelViewMat * vec4(aPosition, 1.0);
    viewCenter.xy  += aOffset;
    gl_Position     = uProjectionMat * viewCenter;
    vTextureCoord   = aTextureCoord;
    vColor          = aColor;
}
