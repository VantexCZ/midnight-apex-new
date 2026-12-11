import { LANE_CENTERS, LANE_WIDTH, ROAD_HALF_WIDTH, ROAD_WIDTH } from './simulation';

// The asphalt extends beneath both crash barriers. Keep paint and wear in the
// same metre-based coordinate system as the cars, studs and collision bounds.
export const ROAD_DECK_WIDTH = ROAD_WIDTH + 2.4;
export const roadU = (x: number) => 0.5 + x / ROAD_DECK_WIDTH;
export const laneTracks = LANE_CENTERS.map(roadU);
export const outerDividers = [roadU(-LANE_WIDTH), roadU(LANE_WIDTH)];
export const shoulderX = ROAD_HALF_WIDTH - 0.27;
