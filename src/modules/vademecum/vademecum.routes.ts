import { Router } from 'express';

import { checkApiKey } from '../../shared/middlewares/auth.middleware';

import { vademecumController } from './index';

const router = Router();

router.get('/medications', checkApiKey, vademecumController.searchMedications);
router.get('/actions', checkApiKey, vademecumController.searchActions);
router.get('/drugs', checkApiKey, vademecumController.searchDrugs);

export default router;
