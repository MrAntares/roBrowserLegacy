#version 300 es
precision highp float;

// The quad, shared by every sprite
in vec2 aPosition;
in vec2 aTextureCoord;

// One sprite per instance; see SpriteBatch.js for how these are packed
in vec4 aPositionZIndex;  // xyz world position, w zIndex
in vec4 aOffsetSize;      // xy offset, zw size (both in world units)
in vec4 aColor;
in vec4 aUV;              // xy top-left, zw bottom-right, in the texture
in vec4 aAngleDepthShadowCap; // angle (degrees), depth, shadow, padding
in vec3 aSource;          // where the pixels are, atlas layer, palette row (see SpriteBatch.js)

out vec2 vTextureCoord;
flat out vec4 vUV;
flat out vec4 vColor;
flat out float vShadow;
flat out vec3 vSource;    // source, atlas layer, palette row

uniform mat4 uModelViewMat;
uniform mat4 uViewModelMat;
uniform mat4 uProjectionMat;

uniform float uCameraZoom;
uniform bool  uDisableDepthCorrection;
uniform float uSpriteDepthSlope; // see SpriteRenderer.vs
uniform vec3  uSpriteRhwBias;    // the client's rhw bias: per sprite, per layer, times the actor's rhw (client units)

// The same as SpriteRenderer.vs, with the per-sprite uniforms read from the instance.
mat4 Project( mat4 mat, vec3 pos) {

    // xyz = x(-z)y + middle of cell (0.5)
    float x =  pos.x + 0.5;
    float y = -pos.z;
    float z =  pos.y + 0.5;

    // Matrix translation
    mat[3].x += mat[0].x * x + mat[1].x * y + mat[2].x * z;
    mat[3].y += mat[0].y * x + mat[1].y * y + mat[2].y * z;
    mat[3].z += (mat[0].z * x + mat[1].z * y + mat[2].z * z);
    mat[3].w += mat[0].w * x + mat[1].w * y + mat[2].w * z;

    // Spherical billboard
    mat[0].xyz = vec3( 1.0, 0.0, 0.0 );
    mat[1].xyz = vec3( 0.0, 1.0, 0.0 );
    mat[2].xyz = vec3( 0.0, 0.0, 1.0 );

    return mat;
}

// The same as SpriteRenderer.vs: the depth (NDC) CRenderObject::PrepareSprite gives a point of the sprite
// The client's sprite layer index (CRenderObject::PrepareSprite's layer: body 0, head 1, ...): entities
// number their layers from zIndex 150 (after the effects), the rest from 1. Not the zIndex itself, which
// would put every entity sprite 15 layers nearer than the client does, in front of what the client draws
// over it (a Sura's front spirit spheres, say).
float spriteLayer(float zIndex) {
    return zIndex >= 150.0 ? zIndex - 150.0 : zIndex - 1.0;
}

// An entity's sprites (zIndex 150 on, and the halo and ghosts drawn under it from 50) keep the zIndex push only
// relative to the body's 150: clientSpriteDepth already is the client's depth, and the whole push put the body
// about two client units nearer than the client does, in front of the effects the client draws over its lower
// half (Heal's column over the robe, CHealEffect)
float entityZindexBase(float zIndex) {
    return zIndex >= 50.0 ? 150.0 : 0.0;
}

float clientSpriteDepth(vec4 viewCenter, float layer) {
    vec4 centerClip = uProjectionMat * viewCenter;
    float below = centerClip.y / centerClip.w - gl_Position.y / gl_Position.w;
    float depth = max(-viewCenter.z + below * uSpriteDepthSlope, 0.000001);
    // its rhw is then raised by (layer + 3) * g_cameraScaleY + distanceScale * g_cameraScaleX, distanceScale
    // going with the actor's own rhw: a sprite lies a few client units (5 a world unit) nearer than its
    // place, in front of the effects drawn at the actor
    float rhw = 0.2 / depth + uSpriteRhwBias.x + uSpriteRhwBias.y * clamp(layer, 0.0, 15.0)
        + uSpriteRhwBias.z * 0.2 / max(-viewCenter.z, 0.000001);
    depth = 0.2 / rhw;
    return (uProjectionMat[2][2] * -depth + uProjectionMat[3][2]) / depth;
}

void main(void) {
    // Rotation, as mat4.rotateZ(-angle) in SpriteRenderer.js
    float angle = -aAngleDepthShadowCap.x / 180.0 * 3.14159265358979;
    float c = cos(angle);
    float s = sin(angle);
    vec2 scaled = aPosition * aOffsetSize.zw;
    vec4 position = vec4( c * scaled.x - s * scaled.y, s * scaled.x + c * scaled.y, 0.0, 1.0 );
    position.x   += aOffsetSize.x;
    position.y   -= aOffsetSize.y + 0.5;

    mat4 modelView = Project(uModelViewMat, aPositionZIndex.xyz);
    vec4 viewPosition = modelView * position;
    vec4 viewCenter   = modelView * vec4( 0.0, 0.0, 0.0, 1.0 );

    gl_Position = uProjectionMat * viewPosition;

    float zIndexPush = aPositionZIndex.w;
    if (!uDisableDepthCorrection) {
        // See SpriteRenderer.vs
        gl_Position.z = clientSpriteDepth(viewCenter, spriteLayer(aPositionZIndex.w)) * gl_Position.w;
        zIndexPush -= entityZindexBase(aPositionZIndex.w);
    }
    gl_Position.z -= (zIndexPush * 0.01 + aAngleDepthShadowCap.y) / max(uCameraZoom, 1.0);

    vTextureCoord = aTextureCoord;
    vUV     = aUV;
    vColor  = aColor;
    vShadow = aAngleDepthShadowCap.z;
    vSource = aSource;
}