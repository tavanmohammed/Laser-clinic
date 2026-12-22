# AllaBeauty Laser & Skin Clinic

React frontend and Express/MongoDB backend. Multi-technician management is in the admin dashboard.

## Catalog and scheduling
- The existing 41 treatments are inserted only if missing, retaining their IDs, names, categories, areas, prices, descriptions and original images. Existing edits and inactive records are retained on restart.
- Alla is the default and existing appointments without a technician are treated as hers without rewriting the database. Unknown legacy services conservatively reserve 120 minutes and the laser until confirmed.
- The administrator can manage treatments, shared prices, treatment duration, technicians, individual weekly schedules/dated days off, and optional technician service qualifications. Inactive treatments/staff are hidden from new bookings, not erased from appointment history.
- One laser machine is shared; Hair Removal always reserves it. Other treatments can be marked as using the same machine. Non-laser services can overlap across different staff.
- Availability checks the entire duration against working hours, clinic-wide closures, blocks, individual hours and all non-cancelled bookings. 15-minute start grid; time/date are local clinic calendar values. New bookings store independent price/duration/staff/machine snapshots and unique per-minute resource keys.
- Duration ranges use the longer end. Custom packages use provisional per-session durations: IDs 41/43 60/75 min, 21 60 min, 38/39 60/75 min. Confirm these, machine use, and staff qualifications before deploying.
- Public availability/catalog don't reveal customer data. Booking lists, edits and deletions require the existing admin JWT. Existing login and email configuration stay unchanged.

## Test before production

Run `npm ci` in both backend and frontend. Run `node --test test/*.test.js` in backend and `npm run build` in frontend.

Integration testing requires **a separate test MongoDB database**, not the live database. Set a test `MONGO_URI`, `JWT_SECRET`, `CLIENT_URL=http://localhost:5173`, and port in backend; ensure email credentials and recipient are not production values. Start backend with `npm run dev` and frontend using `VITE_API_URL=http://localhost:4000` then `npm run dev`. Verify admin login, all treatments, existing data on a restored test copy, new technicians, hours, website/phone bookings, overlapping laser bookings with different staff (reject), separate non-laser appointments (allow), cancellation, and price snapshots.

Before merging, back up production and verify restore in a separate test database. Check existing appointments for historical overlap and unknown treatment IDs. Deploy during a quiet/maintenance period (old server doesn't create resource keys), backend first, then frontend; inspect startup logs for MongoDB/index/seed success. Preserve the original Render env values and use separate secrets for testing. Do not deploy a PR preview that inherits production credentials.
