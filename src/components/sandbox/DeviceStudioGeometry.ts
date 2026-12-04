export type StudioDevice = "phone" | "laptop";

// The GLBs are in metres with the centre of the active glass at the origin,
// its normal along +Z. Fit dimensions also include the lip of the laptop deck.
export const deviceStudioMetrics = {
  phone: {
    width: 435, height: 906, screenWidth: 402, screenHeight: 874,
    glassWidth: .067, glassHeight: .14567, lensDistance: .44, centerLift: 0,
    pivotY: 0, pivotZ: -.004, radius: .0096, floorY: -.0748,
  },
  laptop: {
    width: 1600, height: 1260, screenWidth: 1280, screenHeight: 832,
    glassWidth: .289, glassHeight: .18785, lensDistance: 1.35, centerLift: .043,
    pivotY: -.028, pivotZ: .054, radius: .0022, floorY: -.158,
  },
} as const;

export type StudioPose = {
  yaw: number; pitch: number; roll: number; panX: number; panY: number; zoom: number;
};
export const homePose = (): StudioPose => ({ yaw: 0, pitch: 0, roll: 0, panX: 0, panY: 0, zoom: 1 });
