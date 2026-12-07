import { Router } from 'express';
import {
  updateVehicleLocation,
  getVehicleLocations,
  getVehicleCapacity,
  checkVehicleGeofence,
} from '../controllers/vehicles.js';

const router = Router();

router.get('/locations', getVehicleLocations);
router.get('/:id/capacity', getVehicleCapacity);
router.post('/:id/location', updateVehicleLocation);
router.post('/:id/geofence-check', checkVehicleGeofence);

export default router;
