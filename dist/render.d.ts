/** Everything that draws: cameras, cars, liveries, effects. Browser only, and needs three.js (a peer dependency). */
export { AdaptiveResolution } from './render/adaptive.ts';
export { CameraRig, type Mount, type RigOptions, type RigStage } from './render/cameraRig.ts';
export { CarField, type CarFieldOptions, type Wetness } from './render/carField.ts';
export { cloneCar, loadCar, prepareCar, setLamps, type CarInstance, type CarSpec, type CarTemplate, type WheelId } from './render/carModel.ts';
export { Effects, type ParticleKind } from './render/effects.ts';
export { drawFallbackLivery } from './render/fallbackLivery.ts';
export * from './render/liveryLayout.ts';
export { configureLiveryTexture, createLiveryMaterial, setLiveryTexture } from './render/liveryMaterial.ts';
export { drawNumberPlate, NumberPlates, PLATE_ASPECT, type NumberStyle, type PlateSpot, type PlateStyle } from './render/numberPlates.ts';
export { placeOnGround } from './render/placeOnGround.ts';
export { liveryTexture, RaceCar, type Livery } from './render/raceCar.ts';
export { castShadows, createStage, type Stage, type StageOptions } from './render/stage.ts';
export { fordsOf, Stretches, surfaceStretches } from './render/stretches.ts';
export { buildTrackModel, type TrackModelOptions } from './render/trackModel.ts';
