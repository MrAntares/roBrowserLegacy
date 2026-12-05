#version 300 es
#pragma vscode_glsllint_stage : frag
precision highp float;

in vec2 vTextureCoord;
in vec4 vColor;
out vec4 fragColor;

uniform sampler2D uDiffuse;
float tmp;

void main(void) {
    vec4 textureSample = texture( uDiffuse,  vTextureCoord.st );

    textureSample *= vColor;

    /*if (texture.r < 0.1 && texture.g < 0.1 && texture.b < 0.1) {
        discard;
    }*/

    fragColor = textureSample;

}