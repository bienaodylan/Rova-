import express from 'express';
import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin, requireSupabaseAuth, SupabaseAuthRequest } from './supabaseAdmin.ts';
import { CheckKind, COMPLAINT_WINDOW, nextPhotosDue, requiredPhotos, tooManyComplaints } from './engines/vehicleControl.ts';

const BUCKET = 'driver-files';
const VEHICLES = ['car', 'motorcycle', 'cargo_van', 'truck'];
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function adminOnly(req: SupabaseAuthRequest, res: express.Response, next: express.NextFunction) {
  if (!req.isRovaAdmin) return res.status(403).json({ error: 'Réservé à l’équipe Rovia.' });
  return next();
}

async function must<T extends { error: { message: string } | null }>(query: PromiseLike<T>): Promise<T> {
  const result = await query;
  if (result.error) throw new Error(result.error.message);
  return result;
}

/** Arrête un chauffeur : il n'est plus visible et ses offres en attente sont retirées. */
async function suspend(admin: SupabaseClient, uids: string[], reason: 'photos_due' | 'complaints' | 'manual') {
  if (uids.length === 0) return;
  const now = new Date().toISOString();
  await must(admin.from('drivers').update({ approval_status: 'suspended', suspension_reason: reason, is_online: false, updated_at: now }).in('uid', uids));
  await must(admin.from('driver_dispatch').update({ approval_status: 'suspended', is_online: false, updated_at: now }).in('uid', uids));
  await must(admin.from('delivery_offers').update({ status: 'EXPIRED', updated_at: now }).in('courier_uid', uids).in('status', ['CREATED', 'SENT', 'DELIVERED', 'VIEWED']));
}

/** Photos du mois non envoyées : suspension. Appelé avant chaque recherche de chauffeur. */
export async function suspendOverdueDrivers(admin: SupabaseClient) {
  const { data } = await must(
    admin.from('drivers').select('uid').eq('approval_status', 'approved').lt('photos_due_at', new Date().toISOString()).limit(500)
  );
  await suspend(admin, (data || []).map((d) => String(d.uid)), 'photos_due');
}

export function createVehicleControlRouter() {
  const router = express.Router();
  const handle = (fn: (req: SupabaseAuthRequest, res: express.Response, admin: SupabaseClient) => Promise<unknown>) =>
    async (req: SupabaseAuthRequest, res: express.Response) => {
      const admin = getSupabaseAdmin();
      if (!admin) return res.status(503).json({ error: 'Service indisponible pour le moment.' });
      try {
        await fn(req, res, admin);
      } catch (err) {
        console.error(`${req.method} ${req.path}:`, err instanceof Error ? err.message : err);
        if (!res.headersSent) res.status(500).json({ error: 'Une erreur est survenue. Réessayez.' });
      }
    };

  // --- Suggestions de lieux -------------------------------------------------
  router.get('/places/popular', handle(async (_req, res, admin) => {
    const { data } = await must(admin.rpc('popular_destinations'));
    res.set('Cache-Control', 'public, max-age=900');
    res.json({ places: data || [] });
  }));

  router.get('/places/history', requireSupabaseAuth, handle(async (req, res, admin) => {
    const { data } = await must(
      admin.from('delivery_stops').select('address, lat, lng, created_at').eq('merchant_uid', req.supabaseUser!.id).order('created_at', { ascending: false }).limit(200)
    );
    res.json({ visits: (data || []).map((s) => ({ address: s.address, lat: s.lat, lng: s.lng, at: Date.parse(s.created_at) })) });
  }));

  // --- Espace chauffeur -----------------------------------------------------
  router.get('/driver/me', requireSupabaseAuth, handle(async (req, res, admin) => {
    const uid = req.supabaseUser!.id;
    await suspendOverdueDrivers(admin);
    const [driver, check, answers] = await Promise.all([
      must(admin.from('drivers').select('full_name, phone, vehicle_plate, vehicle_model, vehicle_category, approval_status, suspension_reason, photos_due_at, completed_deliveries').eq('uid', uid).maybeSingle()),
      must(admin.from('driver_checks').select('kind, status, note, created_at').eq('driver_uid', uid).order('created_at', { ascending: false }).limit(1).maybeSingle()),
      must(admin.from('ride_cleanliness').select('clean').eq('driver_uid', uid).order('created_at', { ascending: false }).limit(COMPLAINT_WINDOW)),
    ]);
    const list = answers.data || [];
    res.json({ driver: driver.data, check: check.data, clean: list.filter((a) => a.clean).length, answers: list.length });
  }));

  /** Ouvre un envoi : une adresse à usage unique par photo, dans le dossier du chauffeur. */
  router.post('/driver/uploads', requireSupabaseAuth, handle(async (req, res, admin) => {
    const kind: CheckKind = req.body?.kind === 'refresh' ? 'refresh' : 'signup';
    const checkId = crypto.randomUUID();
    const uploads = await Promise.all(
      requiredPhotos(kind).map(async (key) => {
        const path = `${req.supabaseUser!.id}/${checkId}/${key}.jpg`;
        const { data } = await must(admin.storage.from(BUCKET).createSignedUploadUrl(path));
        return { key, path, token: data!.token };
      })
    );
    res.json({ checkId, bucket: BUCKET, uploads });
  }));

  router.post('/driver/checks', requireSupabaseAuth, handle(async (req, res, admin) => {
    const uid = req.supabaseUser!.id;
    const checkId = str(req.body?.checkId, 60);
    if (!/^[0-9a-f-]{36}$/.test(checkId)) return res.status(400).json({ error: 'Envoi invalide. Recommencez.' });

    const { data: existing } = await must(admin.from('drivers').select('*').eq('uid', uid).maybeSingle());
    const { data: approvedOnce } = await must(
      admin.from('driver_checks').select('id').eq('driver_uid', uid).eq('kind', 'signup').eq('status', 'approved').limit(1).maybeSingle()
    );
    // Tant qu'un dossier complet n'a pas été validé, les papiers restent obligatoires.
    const kind: CheckKind = approvedOnce ? 'refresh' : 'signup';

    const { data: files } = await must(admin.storage.from(BUCKET).list(`${uid}/${checkId}`, { limit: 20 }));
    const names = new Set((files || []).map((f) => f.name));
    const missing = requiredPhotos(kind).filter((key) => !names.has(`${key}.jpg`));
    if (missing.length > 0) return res.status(422).json({ error: 'Il manque des photos.', missing });

    const { data: open } = await must(admin.from('driver_checks').select('id').eq('driver_uid', uid).eq('status', 'pending').limit(1).maybeSingle());
    if (open) return res.status(409).json({ error: 'Votre dossier est déjà en cours de vérification.' });

    const now = new Date().toISOString();
    if (kind === 'signup') {
      const fullName = str(req.body?.fullName, 120);
      const phone = str(req.body?.phone, 40);
      const plate = str(req.body?.plate, 20).toUpperCase();
      const model = str(req.body?.model, 80);
      const category = VEHICLES.includes(req.body?.category) ? String(req.body.category) : 'car';
      if (!fullName || phone.replace(/\D/g, '').length < 8 || !plate || !model) {
        return res.status(422).json({ error: 'Nom, téléphone, véhicule et plaque sont obligatoires.' });
      }
      await must(
        admin.from('users').upsert({ uid, email: req.supabaseUser!.email || '', display_name: fullName, phone }, { onConflict: 'uid', ignoreDuplicates: true })
      );
      const row = { full_name: fullName, phone, vehicle_plate: plate, vehicle_model: model, vehicle_category: category, service_area: 'Abidjan', approval_status: 'under_review', is_online: false, updated_at: now };
      await must(
        existing
          ? admin.from('drivers').update(row).eq('uid', uid)
          : admin.from('drivers').insert({ ...row, uid, license_number: 'Voir la photo du permis' })
      );
    } else if (existing?.approval_status === 'suspended' && existing.suspension_reason !== 'manual') {
      await must(admin.from('drivers').update({ approval_status: 'under_review', updated_at: now }).eq('uid', uid));
    }
    await must(admin.from('driver_checks').insert({ id: checkId, driver_uid: uid, kind, status: 'pending' }));
    res.status(201).json({ ok: true });
  }));

  // --- Validation par l'équipe Rovia ----------------------------------------
  router.get('/ops/driver-checks', requireSupabaseAuth, adminOnly, handle(async (_req, res, admin) => {
    const { data } = await must(
      admin.from('driver_checks').select('id, kind, created_at, driver_uid, drivers(full_name, phone, vehicle_plate, vehicle_model, vehicle_category, suspension_reason)').eq('status', 'pending').order('created_at').limit(50)
    );
    const checks = await Promise.all(
      (data || []).map(async (c) => {
        const keys = requiredPhotos(c.kind as CheckKind);
        const { data: urls } = await admin.storage.from(BUCKET).createSignedUrls(keys.map((k) => `${c.driver_uid}/${c.id}/${k}.jpg`), 3600);
        return { id: c.id, kind: c.kind, createdAt: c.created_at, driver: c.drivers, photos: keys.map((key, i) => ({ key, url: urls?.[i]?.signedUrl || '' })) };
      })
    );
    res.json({ checks });
  }));

  router.post('/ops/driver-checks/:id', requireSupabaseAuth, adminOnly, handle(async (req, res, admin) => {
    const approve = req.body?.approve === true;
    const note = str(req.body?.note, 300);
    if (!approve && !note) return res.status(422).json({ error: 'Dites au chauffeur ce qu’il doit corriger.' });
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const { data: check } = await must(
      admin.from('driver_checks').update({ status: approve ? 'approved' : 'rejected', note: note || null, reviewed_by: req.supabaseUser!.id, reviewed_at: now })
        .eq('id', str(req.params.id, 60)).eq('status', 'pending').select('driver_uid').maybeSingle()
    );
    if (!check) return res.status(409).json({ error: 'Ce dossier a déjà été traité.' });
    const uid = String(check.driver_uid);

    if (approve) {
      const { data: d } = await must(
        admin.from('drivers').update({ approval_status: 'approved', suspension_reason: null, photos_due_at: nextPhotosDue(nowMs), updated_at: now }).eq('uid', uid).select('*').single()
      );
      await must(
        admin.from('driver_dispatch').upsert({
          uid, first_name: String(d.full_name).split(' ')[0], partner_type: d.partner_type, vehicle_category: d.vehicle_category, service_area: d.service_area,
          approval_status: 'approved', is_online: Boolean(d.is_online), current_lat: d.current_lat ?? 5.348, current_lng: d.current_lng ?? -4.017, updated_at: now,
        }, { onConflict: 'uid' })
      );
    } else {
      const { data: d } = await must(admin.from('drivers').select('approval_status').eq('uid', uid).single());
      if (d!.approval_status === 'under_review') await must(admin.from('drivers').update({ approval_status: 'pending', updated_at: now }).eq('uid', uid));
    }
    await admin.from('notifications').insert({
      user_id: uid,
      title: approve ? 'Véhicule validé' : 'Photos à refaire',
      message: approve ? 'Votre véhicule est validé. Prochaines photos dans 30 jours.' : note,
      event_type: approve ? 'driver_approved' : 'driver_rejected',
      read: false,
    });
    res.json({ ok: true });
  }));

  // --- « La voiture était propre ? » ----------------------------------------
  router.get('/rides/to-rate', requireSupabaseAuth, handle(async (req, res, admin) => {
    const week = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const { data } = await must(
      admin.from('deliveries').select('id, driver_name, primary_destination_label').eq('merchant_uid', req.supabaseUser!.id).eq('status', 'delivered').eq('vehicle_category', 'car').neq('driver_uid', '').gt('updated_at', week).order('updated_at', { ascending: false }).limit(5)
    );
    const ids = (data || []).map((d) => d.id);
    const { data: done } = ids.length ? await must(admin.from('ride_cleanliness').select('delivery_id').in('delivery_id', ids)) : { data: [] };
    const answered = new Set((done || []).map((a) => a.delivery_id));
    const ride = (data || []).find((d) => !answered.has(d.id));
    res.json({ ride: ride ? { id: ride.id, driverName: ride.driver_name, destination: ride.primary_destination_label } : null });
  }));

  router.post('/rides/:id/clean', requireSupabaseAuth, handle(async (req, res, admin) => {
    if (typeof req.body?.clean !== 'boolean') return res.status(400).json({ error: 'Réponse invalide.' });
    const { data: ride } = await must(
      admin.from('deliveries').select('id, driver_uid, status').eq('id', str(req.params.id, 128)).eq('merchant_uid', req.supabaseUser!.id).maybeSingle()
    );
    if (!ride || ride.status !== 'delivered' || !ride.driver_uid) return res.status(404).json({ error: 'Course introuvable.' });
    // Un seul avis par course : le premier compte.
    await must(
      admin.from('ride_cleanliness').upsert({ delivery_id: ride.id, driver_uid: ride.driver_uid, rider_uid: req.supabaseUser!.id, clean: req.body.clean }, { onConflict: 'delivery_id', ignoreDuplicates: true })
    );
    if (!req.body.clean) {
      const [answers, last] = await Promise.all([
        must(admin.from('ride_cleanliness').select('clean, created_at').eq('driver_uid', ride.driver_uid).order('created_at', { ascending: false }).limit(COMPLAINT_WINDOW)),
        must(admin.from('driver_checks').select('reviewed_at').eq('driver_uid', ride.driver_uid).eq('status', 'approved').order('reviewed_at', { ascending: false }).limit(1).maybeSingle()),
      ]);
      const list = (answers.data || []).map((a) => ({ clean: Boolean(a.clean), at: Date.parse(a.created_at) }));
      if (tooManyComplaints(list, last.data?.reviewed_at ? Date.parse(last.data.reviewed_at) : 0)) await suspend(admin, [String(ride.driver_uid)], 'complaints');
    }
    res.json({ ok: true });
  }));

  return router;
}
