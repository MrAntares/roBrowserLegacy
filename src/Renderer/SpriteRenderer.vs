#version 300 es
precision highp float;

in vec2 aPosition;
in vec2 aTextureCoord;

out vec2 vTextureCoord;

uniform mat4 uModelViewMat;
uniform mat4 uViewModelMat;
uniform mat4 uProjectionMat;

uniform float uCameraZoom;
uniform float uCameraLatitude;

uniform vec2 uSpriteRendererSize;
uniform vec2 uSpriteRendererOffset;
uniform mat4 uSpriteRendererAngle;
uniform vec3 uSpriteRendererPosition;
uniform float uSpriteRendererDepth;
uniform float uSpriteRendererZindex;
uniform bool  uDisableDepthCorrection;
uniform float uSpriteDepthSlope;  // the client's g_tangent per NDC unit of screen height, in world units
uniform vec3  uSpriteRhwBias;    // the client's rhw bias: per sprite, per layer, times the actor's rhw (client units)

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

// CRenderObject::PrepareSprite: a point of the sprite takes the actor's depth plus g_tangent for each pixel
// it is below the actor on screen (less above it). The quad is in the view plane, so only its depth changes:
// a vertex half the screen below the actor is uSpriteDepthSlope further. As NDC.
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
    // Calculate position base on angle and sprite offset/size
    vec4 position = uSpriteRendererAngle * vec4( aPosition.x * uSpriteRendererSize.x, aPosition.y * uSpriteRendererSize.y, 0.0, 1.0 );
    position.x   += uSpriteRendererOffset.x;
    position.y   -= uSpriteRendererOffset.y + 0.5;

    mat4 modelView = Project(uModelViewMat, uSpriteRendererPosition);
    vec4 viewPosition = modelView * position;
    vec4 viewCenter   = modelView * vec4( 0.0, 0.0, 0.0, 1.0 );

    gl_Position = uProjectionMat * viewPosition;

    float zIndexPush = uSpriteRendererZindex;
    if (!uDisableDepthCorrection) {
        gl_Position.z = clientSpriteDepth(viewCenter, spriteLayer(uSpriteRendererZindex)) * gl_Position.w;
        zIndexPush -= entityZindexBase(uSpriteRendererZindex);
    }
    gl_Position.z -= (zIndexPush * 0.01 + uSpriteRendererDepth) / max(uCameraZoom, 1.0);

    vTextureCoord = aTextureCoord;
}