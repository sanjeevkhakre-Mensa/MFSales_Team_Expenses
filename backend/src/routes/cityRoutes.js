const express = require('express');
const prisma = require('../utils/prisma');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const auditService = require('../services/auditService');
const { authenticate, requireRole } = require('../middleware/auth');
const { classifyTier } = require('../utils/cityTiers');
const distanceEngine = require('../rules/distanceEngine');

const router = express.Router();
router.use(authenticate);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { search } = req.query;
    const where = search
      ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { normalizedName: { contains: search.toLowerCase(), mode: 'insensitive' } }] }
      : {};
    res.json(await prisma.city.findMany({ where, orderBy: { name: 'asc' } }));
  })
);

router.post(
  '/',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const { name, state, region, tier, latitude, longitude } = req.body;
    if (!name) throw ApiError.badRequest('City name is required.');
    const normalizedName = name.trim().toLowerCase();
    const created = await prisma.city.create({
      data: { name: name.trim(), normalizedName, state, region, tier: tier || 'UNMAPPED', latitude: latitude ?? null, longitude: longitude ?? null },
    });
    await auditService.record({ entityType: 'City', entityId: created.id, action: 'CREATED', userId: req.user.id, role: 'ADMIN', newValue: created });
    res.status(201).json(created);
  })
);

router.put(
  '/:id',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const before = await prisma.city.findUnique({ where: { id: req.params.id } });
    if (!before) throw ApiError.notFound('City not found');
    const { name, state, region, tier, latitude, longitude, status } = req.body;
    const updated = await prisma.city.update({
      where: { id: req.params.id },
      data: { name, normalizedName: name ? name.trim().toLowerCase() : undefined, state, region, tier, latitude, longitude, status },
    });
    await auditService.record({ entityType: 'City', entityId: updated.id, action: 'UPDATED', userId: req.user.id, role: 'ADMIN', oldValue: before, newValue: updated });
    res.json(updated);
  })
);

// Resolves a place picked from a live map search (e.g. Google Places Autocomplete) to a
// City Master row — finds an existing one by normalized name, or creates a new one using
// the spec's own deterministic Tier A/B/catch-all-C rule (never guessing a tier for a
// place that IS on the fixed list, and never inventing a value for one that isn't).
// Any authenticated user can call this — a Sales User searching "Ambala" in New Expense
// needs it exactly as much as an Admin does, and it never touches policy/financial data.
router.post(
  '/resolve',
  asyncHandler(async (req, res) => {
    const { name, latitude, longitude, state } = req.body;
    if (!name) throw ApiError.badRequest('Place name is required.');

    const cleanName = name.trim();
    const normalizedName = cleanName.toLowerCase();

    const existing = await prisma.city.findUnique({ where: { normalizedName } });
    if (existing) {
      // Backfill coordinates if this row predates having any (e.g. seeded from Excel data).
      if ((existing.latitude === null || existing.longitude === null) && latitude && longitude) {
        const updated = await prisma.city.update({ where: { id: existing.id }, data: { latitude, longitude } });
        return res.json(updated);
      }
      return res.json(existing);
    }

    const tier = classifyTier(cleanName);
    const created = await prisma.city.create({
      data: { name: cleanName, normalizedName, state: state || null, tier, latitude: latitude ?? null, longitude: longitude ?? null },
    });
    await auditService.record({
      entityType: 'City',
      entityId: created.id,
      action: 'CREATED_FROM_PLACE_SEARCH',
      userId: req.user.id,
      role: req.user.roles[0],
      newValue: created,
    });
    res.status(201).json(created);
  })
);

// Wikipedia lookup for the City Master "New City" form — unlike Google Places, this needs
// no API key at all, so it's available immediately. Fetched server-side (not from the
// browser) to sidestep any CORS variance and to keep the outbound target hardcoded to
// Wikipedia's own domain — only the path segment is user-influenced, never the host.
// Auto-fills State (parsed from Wikipedia's short description, e.g. "City in Punjab,
// India") and coordinates; Tier is never touched here — that stays the spec's fixed
// Tier A/B/catch-all-C rule, decided by an Admin, never inferred from population or any
// other external signal.
router.get(
  '/lookup-wikipedia',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const { name } = req.query;
    if (!name) throw ApiError.badRequest('name is required.');

    try {
      const wikiRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name.trim())}`);
      if (!wikiRes.ok) return res.json({ found: false, reason: `No Wikipedia page found for "${name}".` });

      const data = await wikiRes.json();
      if (data.type === 'disambiguation') {
        return res.json({ found: false, reason: 'That name is ambiguous on Wikipedia — try adding the state, e.g. "Bhopal, Madhya Pradesh".' });
      }

      const stateMatch = /\bin\s+([A-Za-z .]+?),\s*India\b/.exec(data.description || '');

      res.json({
        found: true,
        title: data.title,
        description: data.description || null,
        extract: data.extract || null,
        latitude: data.coordinates ? data.coordinates.lat : null,
        longitude: data.coordinates ? data.coordinates.lon : null,
        state: stateMatch ? stateMatch[1].trim() : null,
        sourceUrl: data.content_urls?.desktop?.page || null,
      });
    } catch (err) {
      res.json({ found: false, reason: 'Wikipedia lookup failed — enter the details manually.' });
    }
  })
);

// On-demand distance lookup for the New Expense form — same engine and cache the
// validation pass uses later, so what the employee sees while filling the form is exactly
// what will be checked against their claimed KM after submission (spec §32-35).
router.get(
  '/distance',
  asyncHandler(async (req, res) => {
    const { fromCityId, toCityId } = req.query;
    if (!fromCityId || !toCityId) throw ApiError.badRequest('fromCityId and toCityId are required.');
    const result = await distanceEngine.getDistance(fromCityId, toCityId);
    res.json(result);
  })
);

module.exports = router;
