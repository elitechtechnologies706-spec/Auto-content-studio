import { eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetProfileResponse,
  SaveOnboardingProfileBody,
  SaveOnboardingProfileResponse,
  UpdateProfileBody,
  UpdateProfileResponse,
} from "@workspace/api-zod";
import {
  activityLogsTable,
  brandProfilesTable,
  db,
  subscriptionsTable,
  usersTable,
} from "@workspace/db";
import { isAdminEmail } from "../lib/admin-access";
import { generateBrandPlan } from "../lib/content-generation";
import { validateSocialAccountIds } from "../lib/social-account-selection";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();

function readBrandVoice(brand: { brandBrain: unknown; tone: string | null } | undefined): string | null {
  if (brand?.brandBrain && typeof brand.brandBrain === "object" && !Array.isArray(brand.brandBrain)) {
    const voice = (brand.brandBrain as Record<string, unknown>).voice;
    if (typeof voice === "string" && voice.trim()) return voice.trim();
  }
  return brand?.tone ?? null;
}

router.get("/profile", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, authUser.id))
    .limit(1);
  if (!user) {
    res.status(404).json({ error: "Profile not found." });
    return;
  }

  const [brand] = await db
    .select({ brandBrain: brandProfilesTable.brandBrain, tone: brandProfilesTable.tone })
    .from(brandProfilesTable)
    .where(eq(brandProfilesTable.userId, authUser.id))
    .limit(1);
  const [subscription] = await db
    .select({ lifetimeAccess: subscriptionsTable.lifetimeAccess })
    .from(subscriptionsTable)
    .where(eq(subscriptionsTable.userId, authUser.id))
    .limit(1);
  res.json(
    GetProfileResponse.parse({
      ...user,
      fullName: user.fullName ?? authUser.fullName ?? null,
      role: user.role ?? "client",
      brandVoice: readBrandVoice(brand),
      isAdmin: user.role === "admin" && isAdminEmail(authUser.email),
      isLifetimeMember:
        subscription?.lifetimeAccess === true ||
        (authUser.isAdmin === true && authUser.actorId === authUser.id),
    }),
  );
});

router.post("/profile/onboarding", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const parsed = SaveOnboardingProfileBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a business name and choose a niche." });
    return;
  }
  await db.transaction(async (tx) => {
    await tx
      .update(usersTable)
      .set({ businessName: parsed.data.businessName.trim(), updatedAt: new Date() })
      .where(eq(usersTable.id, authUser.id));
    await tx
      .insert(brandProfilesTable)
      .values({ userId: authUser.id, industry: parsed.data.niche.trim() })
      .onConflictDoUpdate({
        target: brandProfilesTable.userId,
        set: { industry: parsed.data.niche.trim(), updatedAt: new Date() },
      });
    await tx.insert(activityLogsTable).values({
      userId: authUser.id,
      action: "onboarding_completed",
      message: "Business name and niche saved during onboarding.",
    });
  });

  res.json(SaveOnboardingProfileResponse.parse({ saved: true }));
});

router.patch("/profile", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const parsed = UpdateProfileBody.safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
    res.status(400).json({ error: "Add at least one profile field to update." });
    return;
  }
  if (parsed.data.defaultSocialAccountIds !== undefined) {
    const accountError = await validateSocialAccountIds(
      authUser.id,
      parsed.data.defaultSocialAccountIds,
    );
    if (accountError) {
      res.status(400).json({ error: accountError });
      return;
    }
  }

  const user = await db.transaction(async (tx) => {
    const [updatedUser] = await tx
      .update(usersTable)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(usersTable.id, authUser.id))
      .returning();
    if (!updatedUser) return null;

    await tx
      .insert(brandProfilesTable)
      .values({
        userId: authUser.id,
        locationDetails: updatedUser.location,
      })
      .onConflictDoUpdate({
        target: brandProfilesTable.userId,
        set: {
          locationDetails: updatedUser.location,
          updatedAt: new Date(),
        },
      });
    await tx.insert(activityLogsTable).values({
      userId: authUser.id,
      action: "profile_updated",
      message: "Business profile updated.",
    });
    return updatedUser;
  });
  if (!user) {
    res.status(404).json({ error: "Profile not found." });
    return;
  }

  let planGenerated = false;
  let planMessage: string | null = null;
  if (!user.businessName?.trim()) {
    planMessage = "Profile saved. Add a business name to generate a content plan.";
  } else {
    try {
      const [currentBrand] = await db
        .select({
          industry: brandProfilesTable.industry,
          tone: brandProfilesTable.tone,
          audience: brandProfilesTable.audience,
          businessDescription: brandProfilesTable.businessDescription,
          locationDetails: brandProfilesTable.locationDetails,
        })
        .from(brandProfilesTable)
        .where(eq(brandProfilesTable.userId, authUser.id))
        .limit(1);
      const generated = await generateBrandPlan({
        userId: authUser.id,
        businessName: user.businessName,
        whatsappNumber: user.whatsappNumber,
        location: user.location,
        logoUrl: user.logoUrl,
        brandColors: user.brandColors,
        platforms: user.platforms,
        currentBrand: currentBrand ?? null,
      });
      if (generated.data) {
        planGenerated = true;
        planMessage = generated.reused
          ? "Profile saved. Your existing 30-day content plan is still available."
          : generated.configured
            ? `Your 30-day content plan is ready with ${generated.postsCreated} reviewable draft posts.`
            : `A 30-day starter plan is ready with ${generated.postsCreated} reviewable drafts. AI is unavailable, so review the profile-based copy before use.`;
      }
    } catch (error) {
      req.log.warn(
        { err: error, userId: authUser.id },
        "Profile saved, but content-plan generation failed",
      );
      planMessage =
        "Profile saved, but the content plan could not be generated. Try saving again later.";
    }
  }

  const [savedBrand] = await db
    .select({ brandBrain: brandProfilesTable.brandBrain, tone: brandProfilesTable.tone })
    .from(brandProfilesTable)
    .where(eq(brandProfilesTable.userId, authUser.id))
    .limit(1);
  const [subscription] = await db
    .select({ lifetimeAccess: subscriptionsTable.lifetimeAccess })
    .from(subscriptionsTable)
    .where(eq(subscriptionsTable.userId, authUser.id))
    .limit(1);
  res.json(
    UpdateProfileResponse.parse({
      profile: {
        ...user,
        fullName: user.fullName ?? authUser.fullName ?? null,
        role: user.role ?? "client",
        brandVoice: readBrandVoice(savedBrand),
        isAdmin: user.role === "admin" && isAdminEmail(authUser.email),
        isLifetimeMember:
          subscription?.lifetimeAccess === true ||
          (authUser.isAdmin === true && authUser.actorId === authUser.id),
      },
      planGenerated,
      planMessage,
    }),
  );
});

export default router;
