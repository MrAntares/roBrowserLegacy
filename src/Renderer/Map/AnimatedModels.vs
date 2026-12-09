#version 300 es  
precision highp float;  
  
in vec3 aPosition;  
in vec3 aNormal;  
in vec2 aTextureCoord;  
in float aAlpha;  
in float aMatrixIndex;  
  
out vec2 vTextureCoord;  
out vec3 vColor;
out float vAlpha;  
out float vFogFactor;  
out vec3 vWorldPos;  
  
uniform mat4 uModelViewMat;  
uniform mat4 uProjectionMat;  
uniform mat3 uNormalMat;  
  
uniform vec3 uLightDirection;  
uniform bool uUnlit;
uniform vec3 uLightAmbient;  
uniform vec3 uLightDiffuse;  
  
uniform bool uFogUse;  
uniform float uFogNear;  
uniform float uFogFar;  
  
uniform highp sampler2D uMatrixTexture;  
// the frame-0 matrices: C3dActor::Assign animates to frame 0 and Prepare lights the model once from there
uniform highp sampler2D uLitMatrixTexture;
  
mat4 fetchMatrix(highp sampler2D matrices, int index) {  
    int width = textureSize(matrices, 0).x;  
    int pixelIndex = index * 4;  
    ivec2 base = ivec2(pixelIndex % width, pixelIndex / width);  
    vec4 row0 = texelFetch(matrices, base, 0);  
    vec4 row1 = texelFetch(matrices, base + ivec2(1, 0), 0);  
    vec4 row2 = texelFetch(matrices, base + ivec2(2, 0), 0);  
    vec4 row3 = texelFetch(matrices, base + ivec2(3, 0), 0);  
    return mat4(row0, row1, row2, row3);  
}  
  
void main(void) {  
    mat4 M = fetchMatrix(uMatrixTexture, int(aMatrixIndex));  
    // the placement's colour rides in the fourth row, which an affine matrix leaves 0
    vec3 placement = vec3(M[0].w, M[1].w, M[2].w);
    M[0].w = 0.0;
    M[1].w = 0.0;
    M[2].w = 0.0;
    vec4 worldPos = M * vec4(aPosition, 1.0);  
    vec4 position = uModelViewMat * worldPos;  
    gl_Position = uProjectionMat * position;  
  
    vTextureCoord = aTextureCoord;  
    // an alpha of 1.5 or more is alpha + 2: the vertex takes half the light (RSM.vertexAlpha)
    float halved = step(1.5, aAlpha);
    vAlpha = aAlpha - 2.0 * halved;
    float shade = 1.0 - 0.5 * halved;
    vWorldPos = worldPos.xyz;  
  
    mat4 L = fetchMatrix(uLitMatrixTexture, int(aMatrixIndex));
    vec3 c0 = normalize(L[0].xyz);  
    vec3 c1 = normalize(L[1].xyz);  
    vec3 c2 = normalize(L[2].xyz);  
    mat3 rotMat = mat3(c0, c1, c2);  
    vec3 normal = normalize(rotMat * aNormal);  
  
    // C3dActor::Prepare's LitColor: min(dot x diffuse + ambient, 1), halved on a shaded vertex, times the placement
    // colour; unlit models take the colour alone. The client reads the RSW light opacity and never uses it.
    float lightWeight = max(dot(normal, uLightDirection), 0.0);  
    vColor = uUnlit ? placement : min(lightWeight * uLightDiffuse + uLightAmbient, vec3(1.0)) * shade * placement;
  
    if (uFogUse) {  
        float depth = length(position.xyz);  
        vFogFactor = clamp((uFogFar - depth) / (uFogFar - uFogNear), 0.0, 1.0);  
    } else {  
        vFogFactor = 1.0;  
    }  
}