#version 300 es
#pragma vscode_glsllint_stage : vert
precision highp float;

in vec2 aPosition;
in vec2 aTextureCoord;
in vec4 aPosSize;
in vec4 aColor;
in vec2 aExtra;

out vec2 vTextureCoord;
out vec4 vColor;

uniform mat4 uModelViewMat;
uniform mat4 uProjectionMat;
uniform mat4 uTextureRotMats[5];
uniform mat4 uRotationMats[5];

uniform float uCameraZoom;

void main(void) {
    int idx = int(aExtra.y);
    float size = aPosSize.w;

    vec4 position  = vec4(aPosSize.x + 0.5, -aPosSize.z - 2.0, aPosSize.y + 0.5, 1.0);

    vec4 pos2      = vec4(aPosition.x * size, 0.0, aPosition.y * size, 0.0) * uTextureRotMats[idx];
    pos2.x        += 1.0;
    position      += pos2 * uRotationMats[idx];

    gl_Position    = uProjectionMat * uModelViewMat * position;
    gl_Position.z -= aExtra.x / max(uCameraZoom, 1.0);

    vTextureCoord  = aTextureCoord;
    vColor         = aColor;
}