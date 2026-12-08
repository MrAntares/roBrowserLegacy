#version 300 es
precision highp float;

in vec3 aPosition;
in vec3 aVertexNormal; // the face colour MapLoader baked (ModelLighting.js), not a normal
in vec2 aTextureCoord;
in float aAlpha;

out vec2 vTextureCoord;
out vec3 vColor;
out float vAlpha;
out vec3 vWorldPos;

uniform mat4 uModelViewMat;
uniform mat4 uProjectionMat;


void main(void) {
	gl_Position     = uProjectionMat * uModelViewMat * vec4( aPosition, 1.0);

	vTextureCoord   = aTextureCoord;
	vAlpha          = aAlpha;
	vWorldPos       = aPosition;
	// C3dActor::Prepare lights each face corner once, when the map loads
	vColor          = aVertexNormal;
}