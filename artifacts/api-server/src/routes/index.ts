import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import profileRouter from "./profile";
import dashboardRouter from "./dashboard";
import contentRouter from "./content";
import storageRouter from "./storage";
import socialAccountsRouter from "./social-accounts";
import clientsRouter from "./clients";
import adminRouter from "./admin";
import supportRouter from "./support";
import campaignsRouter from "./campaigns";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(profileRouter);
router.use(clientsRouter);
router.use(adminRouter);
router.use(dashboardRouter);
router.use(contentRouter);
router.use(socialAccountsRouter);
router.use(storageRouter);
router.use(supportRouter);
router.use(campaignsRouter);

export default router;
