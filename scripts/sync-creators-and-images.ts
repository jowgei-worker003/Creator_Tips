import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { db, pool } from '../src/db/index.ts';
import { creatorImages, creatorProfiles } from '../src/db/schema.ts';
import {
  cleanupCreatorImageAsset,
  storeCreatorImageFile,
} from '../src/server/storage.ts';
import {
  MAX_CREATOR_IMAGES,
  normalizeSlug,
  validateImageMagicBytes,
  validateImageUploadInput,
  validateSlug,
} from '../src/utils/validation.ts';

const TARGET_CREATORS = [
  'Alexa',
  'Amber',
  'Angela',
  'Angelina',
  'Angelina Thai',
  'Ashley',
  'Camilla',
  'Daisy Smith',
  'Daniela Voz',
  'Hailey',
  'Haley Monroe',
  'Jasmine',
  'Lara',
  'Leia',
  'Monica',
  'Noki',
  'NYX',
  'Sierra',
  'Silver Siren',
  'Sophia',
  'Sophie',
] as const;

const CREATORS_ROOT =
  process.env.CREATORS_SOURCE_DIR ||
  path.resolve(process.cwd(), '..', 'CREATORS');

async function main() {
  if (!fs.existsSync(CREATORS_ROOT)) {
    throw new Error(`Creators source directory not found: ${CREATORS_ROOT}`);
  }

  for (const name of TARGET_CREATORS) {
    const slugCheck = validateSlug(normalizeSlug(name));
    if (!slugCheck.valid) {
      throw new Error(`Invalid slug for ${name}: ${slugCheck.error}`);
    }
    const slug = slugCheck.normalized;

    let [creator] = await db
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.slug, slug));

    if (!creator) {
      [creator] = await db
        .insert(creatorProfiles)
        .values({
          name,
          slug,
          shortIntro: `${name} on Gratilo`,
          bio: '',
          welcomeMessage: '',
          preferredWording: `Send ${name} appreciation`,
          socialLinksJson: {},
          status: 'active',
          createdByEmail: process.env.OWNER_EMAIL || 'gmuraguri75@gmail.com',
        })
        .returning();
      console.log(`Created creator: ${name} (/${slug})`);
    } else if (creator.status !== 'active' || creator.deletedAt) {
      [creator] = await db
        .update(creatorProfiles)
        .set({ status: 'active', deletedAt: null, updatedAt: new Date() })
        .where(eq(creatorProfiles.id, creator.id))
        .returning();
      console.log(`Reactivated creator: ${name} (/${slug})`);
    }

    const imagesDir = path.join(CREATORS_ROOT, name, 'images');
    const files = fs.existsSync(imagesDir)
      ? fs
          .readdirSync(imagesDir)
          .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
          .sort()
          .slice(0, MAX_CREATOR_IMAGES)
      : [];

    if (files.length === 0) {
      console.log(`  ${name}: 0 supplied photos (kept empty)`);
      continue;
    }

    const existingImages = await db
      .select()
      .from(creatorImages)
      .where(eq(creatorImages.creatorId, creator.id));

    // If Sierra still only has the legacy bundled asset, replace it cleanly
    if (
      slug === 'sierra' &&
      existingImages.length === 1 &&
      existingImages[0].url.includes('/src/assets/images/')
    ) {
      const legacy = existingImages[0];
      await db.delete(creatorImages).where(eq(creatorImages.id, legacy.id));
      await cleanupCreatorImageAsset(legacy.url);
      existingImages.length = 0;
    }

    if (existingImages.length >= files.length) {
      console.log(
        `  ${name}: already has ${existingImages.length} image(s) in DB, skipping`
      );
      continue;
    }

    const tempDir = path.resolve(process.cwd(), 'uploads', 'tmp-sync');
    fs.mkdirSync(tempDir, { recursive: true });

    let order = existingImages.length;
    for (let i = existingImages.length; i < files.length; i++) {
      const fileName = files[i];
      const srcPath = path.join(imagesDir, fileName);
      const ext = path.extname(fileName).toLowerCase();
      const mimeType =
        ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : 'image/jpeg';
      const buf = fs.readFileSync(srcPath);
      const inputCheck = validateImageUploadInput({
        currentImageCount: order,
        mimeType,
        sizeBytes: buf.length,
      });
      if (!inputCheck.valid) {
        console.warn(`  Skipping ${fileName}: ${inputCheck.error}`);
        continue;
      }
      const magicCheck = validateImageMagicBytes(buf, mimeType);
      if (!magicCheck.valid) {
        console.warn(`  Skipping ${fileName}: ${magicCheck.error}`);
        continue;
      }

      const safeFilename = `${slug}-${Date.now()}-${i + 1}${ext}`;
      const tempCopy = path.join(tempDir, safeFilename);
      fs.copyFileSync(srcPath, tempCopy);

      const stored = await storeCreatorImageFile({
        localFilePath: tempCopy,
        filename: safeFilename,
        mimeType,
        creatorId: creator.id,
      });

      await db.insert(creatorImages).values({
        creatorId: creator.id,
        url: stored.url,
        altText: `${name} photo ${i + 1}`,
        isPrimary: order === 0,
        displayOrder: order,
        mimeType,
        sizeBytes: buf.length,
      });
      order++;
      console.log(`  Uploaded ${name} [${order}/${files.length}] -> ${stored.storageBackend}`);
    }
  }

  // Archive Amara safely if present and has 0 transactions
  const [amara] = await db
    .select()
    .from(creatorProfiles)
    .where(and(eq(creatorProfiles.slug, 'amara')));
  if (amara && amara.status !== 'archived') {
    await db
      .update(creatorProfiles)
      .set({ status: 'archived', updatedAt: new Date() })
      .where(eq(creatorProfiles.id, amara.id));
    console.log('Archived legacy demo creator: Amara (/amara)');
  }

  console.log('Creator sync complete.');
  await pool.end();
}

main().catch(async (err) => {
  console.error('Creator sync failed:', err);
  await pool.end().catch(() => undefined);
  process.exitCode = 1;
});
