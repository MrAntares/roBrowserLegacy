#version 300 es
precision highp float;

in vec2 aPosition;
in vec4 aCornerX;
in vec4 aCornerY;
in vec4 aSpriteColor;
in vec4 aPosBase;
in vec4 aOffsetAngle;

out vec2 vTextureCoord;
out vec4 vSpriteColor;

uniform mat4 uModelViewMat;
uniform mat4 uProjectionMat;

const float pixelRatio = 1.0 / 35.0;

mat4 Project( mat4 mat, vec3 pos) {

	// xyz = x(-z)y + middle of cell (0.5)
	float x =  pos.x + 0.5;
	float y = -pos.z;
	float z =  pos.y + 0.5;

	// Matrix translation
	mat[3].x += mat[0].x * x + mat[1].x * y + mat[2].x * z;
	mat[3].y += mat[0].y * x + mat[1].y * y + mat[2].y * z;
	mat[3].z += mat[0].z * x + mat[1].z * y + mat[2].z * z;
	mat[3].w += mat[0].w * x + mat[1].w * y + mat[2].w * z;

	// Spherical billboard
	mat[0].xyz = vec3( 1.0, 0.0, 0.0 );
	mat[1].xyz = vec3( 0.0, 1.0, 0.0 );
	mat[2].xyz = vec3( 0.0, 0.0, 1.0 );

	return mat;
}

void main(void) {
	vTextureCoord = aPosition;
	vSpriteColor = aSpriteColor;

	int corner = int(aPosition.x + aPosition.y * 2.0);
	float r = radians(-aOffsetAngle.z);
	vec2 p = vec2(aCornerX[corner] * pixelRatio, -aCornerY[corner] * pixelRatio);
	vec4 position = vec4(p.x * cos(r) - p.y * sin(r), p.x * sin(r) + p.y * cos(r), 0.0, 1.0);
	position.x   += aOffsetAngle.x * pixelRatio;
	position.y   -= aOffsetAngle.y * pixelRatio + aPosBase.w;

	// Project to camera plane
	gl_Position    = uProjectionMat * Project(uModelViewMat, aPosBase.xyz) * position;
	gl_Position.z -= 0.1;
}