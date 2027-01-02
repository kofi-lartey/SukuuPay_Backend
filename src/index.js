import express from 'express';
import { MONGODB_URI, PORT, SECRET, NODE_ENV, CLIENT_URL } from './config/env.js';
import cors from 'cors';
import mongoose from 'mongoose';
import job from './utils/cron.js';
import installmentReminderJob from './jobs/installmentReminder.job.js';
import healthCheckJob from './jobs/healthCheck.job.js';
import teacherAttendanceJob from './jobs/teacherAttendance.job.js';
import studentAttendanceJob from './jobs/studentAttendance.job.js';
import reportJob from './jobs/reportJob.js';
import subscriptionGraceJob from './jobs/subscriptionGrace.job.js';
import trialExpiryJob from './jobs/trialExpiry.job.js';
import calendarJob from './jobs/calendar.job.js';
import smsQueueJob from './jobs/smsQueue.job.js';
import durableSchedulersJob from './jobs/durableSchedulers.job.js';
import routes from './routes/index.js';
import { healthRoute } from './routes/health.routes.js';
import { whatsappRoute } from './routes/whatsapp.routes.js';
import { webhookRoute } from './routes/webhooks.routes.js';
import errorHandler from './middleware/errorHandler.js';
import { recordRequestError } from './utils/errorBuffer.js';
import { ensureSuperAdmin } from './boot/ensureSuperAdmin.js';
import { migrateGateways } from './boot/migrateGateways.js';
import { migrateFreePlans } from './boot/migrateFreePlans.js';
import { reconcileProviderIdIndex } from './boot/reconcileProviderIdIndex.js';
import { reconcileNullableUniqueIndexes } from './boot/reconcileNullableUniqueIndexes.js';
import { reconcileDeclaredIndexSpecs } from './boot/reconcileDeclaredIndexSpecs.js';
import { setCommunityIO } from './services/communityEventEmitter.js';
import { Server } from 'socket.io';
import createCommunityGateway from './sockets/communityGateway.js';
import { setVerificationIO } from './sockets/verificationGateway.js';

// Validate critical secrets at startup
if (!SECRET || SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET must be set and at least 32 characters long');
  process.exit(1);
}
if (NODE_ENV === 'production' && SECRET === 'dev-secret') {
  console.error('FATAL: Production JWT_SECRET cannot be the default value');
  process.exit(1);
}

const app = express();

job.start(); // Start the cron job to run the health check every 14 minutes
installmentReminderJob.start(); // Daily 08:00 Accra sweep of plan installments
healthCheckJob.start(); // Every 5 min: probes MongoDB, payment gateways and SMS
teacherAttendanceJob.start(); // Every 5 min: marks missed teacher periods
studentAttendanceJob.start(); // Daily 18:00 Accra: marks unrecorded student days missed
reportJob.start(); // Every minute: processes queued report export jobs
subscriptionGraceJob.start(); // Every hour: locks grace-period subscriptions whose seven-day window has elapsed
trialExpiryJob.start(); // Every hour: flips lapsed three-month trials to `expired` and starts the lockdown
calendarJob.start(); // Every 5 min: school calendar vacating/reopening notifications
smsQueueJob.start(); // Every minute: drains queued/scheduled SMS broadcasts (durable, was manual-only)
durableSchedulersJob.start(); // Every minute: runs due scheduled email/WhatsApp jobs (durable, restart-safe)
app.set('trust proxy', 1);

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// Raw body capture
// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
// Meta and Arkesel sign the exact bytes they sent, so their callbacks
// can only be authenticated against the unparsed body: a JSON parse followed by
// `JSON.stringify` reorders nothing but re-escapes unicode, collapses nothing
// but rewrites the separators, and the HMAC will not match. `verify` hands us
// the buffer before the parser discards it.
//
// `req.rawBody` is read only by the signature verifiers in
// utils/signatures.js; nothing else should depend on it.
const captureRawBody = (req, res, buf) => {
  req.rawBody = buf;
};

app.use(express.json({ verify: captureRawBody }));
// Arkesel posts its delivery report as a form, which needs the same treatment.
app.use(express.urlencoded({ extended: true, verify: captureRawBody }));

// CORS configuration - restrict origins in production
const allowedOrigins = (process.env.ALLOWED_ORIGINS || CLIENT_URL || '').split(',').map(o => o.trim()).filter(Boolean);
const isProd = NODE_ENV === 'production';
// Local dev servers (Vite/CRA) run on a loopback host with an arbitrary port.
// They are only ever auto-allowed outside production, so a deployed API never
// accepts an unlisted origin.
const isLoopbackOrigin = (origin) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin);
const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, server-to-server).
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    if (!isProd && isLoopbackOrigin(origin)) return callback(null, true);
    // Reject with a CORS-flavoured error the error handler can answer as 403,
    // rather than an unhandled throw.
    const err = new Error('Not allowed by CORS');
    err.status = 403;
    err.code = 'CORS_NOT_ALLOWED';
    return callback(err);
  },
  credentials: true,
};
app.use(cors(corsOptions));

// Health, version and ping are mounted at the root: a load balancer and an
// uptime monitor reach them before any path prefix is applied.
app.use('/', healthRoute);

// Third-party callbacks are mounted at the root as well, because the URLs are
// registered with the providers and must stay stable. The same routers are also
// mounted under /api below, so an operator working from the rest of the API can
// reach them at the documented /api path too.
app.use('/', webhookRoute);
app.use('/', whatsappRoute);

app.use('/api', routes);

app.use((_req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

// Feeds the in-process error ring buffer (`utils/errorBuffer.js`) that backs
// `GET /admin/health/errors`, then forwards. Nothing is persisted anywhere Ã¢â‚¬â€
// `errorHandler.js` below only console.errors Ã¢â‚¬â€ so without this the console's
// recent-errors screen has no data and would have to invent some.
//
// Registered immediately before `errorHandler` so it sees the error first, and it
// is purely additive: `errorHandler` stays the single authority on what a client
// sees, still the thing that strips 5xx messages. The `next(error)` here is
// Express's own mechanism Ã¢â‚¬â€ an errored request has no handler left to answer it Ã¢â‚¬â€
// and is not the "never forward an error" rule that applies to controllers.
app.use(recordRequestError);

app.use(errorHandler);

// Bind the port BEFORE connecting to MongoDB.
//
// Render (and most PaaS routers) route traffic to the process by probing the
// port it was told to expect, and they give a deploy only a short window to
// accept a connection. Listening only after `mongoose.connect()` resolved meant
// any slow, retried, or failed connection left nothing bound, so the deploy
// died with "No server listening on port Ã¢â‚¬Â¦" even though the process was alive
// and the database was fine.
//
// Listening first also means `/health` is reachable while the database is still
// connecting or down Ã¢â‚¬â€ which is exactly when an operator or uptime monitor most
// needs a truthful answer. The health controller already reports the database
// state, so the endpoint can describe a degraded instance instead of not
// answering at all.
const server = app.listen(PORT, () => {
  // 0.0.0.0, not localhost: a server bound to loopback is unreachable from
  // outside the container, which presents the same symptom as never binding.
  console.log(`Server listening on port ${PORT} (bound 0.0.0.0)`);
});

// Socket.io Ã¢â‚¬â€ the community feature's realtime half. It is attached to the same
// HTTP server Express is already listening on, so no port and no proxy config
// is introduced; only the upgrade path and a namespace.
const io = new Server(server, {
  cors: corsOptions,
});

// Create the community gateway and attach connection handlers to the io instance.
const communityGateway = createCommunityGateway(io);

// Attach the verification gateway's event emitters to the io instance.
setVerificationIO(io);

// Attach the community gateway's event emitters to the io instance.
setCommunityIO(io, communityGateway);

export default app;
export { io as communityIO, server as communityServer, communityGateway };

mongoose.connect(MONGODB_URI)
  .then(async () => {
    console.log('Connected to MongoDB successfully!');

    // The single platform owner, provisioned from SUPER_ADMIN_EMAIL /
    // SUPER_ADMIN_PASSWORD and reconciled on every boot.
    //
    // It runs here, inside the connect handler, and not beside `app.listen`
    // because it writes to Mongo Ã¢â‚¬â€ and `app.listen` is deliberately first so a
    // slow connect cannot kill a deploy (see the comment above). A reconcile that
    // could not reach the database would provision nothing and report success.
    //
    // Fatal on failure, like the connect itself: an instance whose port is bound
    // and whose `/health` answers 200, with no account that can reach
    // `/api/admin`, is worse than an instance that restarts. There is no in-product
    // way to create a platform owner Ã¢â‚¬â€ that is the point of the invariant Ã¢â‚¬â€ so a
    // silent failure here has no recovery but a redeploy, and a loud one at least
    // says why.
    await ensureSuperAdmin();
    // One-shot migration: move any school still on a retired gateway mode
    // (hubtel, paystack, arke, mnotify) to the sole active gateway, moolre.
    // Idempotent Ã¢â‚¬â€ re-runs are a no-op.
    await migrateGateways();
    // One-shot migration: retire the permanent `free` plan, moving any school
    // still on it onto a fresh three-month trial. Idempotent — re-runs are a no-op.
    await migrateFreePlans();
    // Replace the legacy unique `providerId` index (which indexed explicit
    // `null`s, so only one password-only invite could ever succeed per
    // database) with the declared partial one. Idempotent Ã¢â‚¬â€ re-runs are a no-op.
    await reconcileProviderIdIndex();
    // The same repair for the unique indexes over nullable fields: a unique
    // index that admits an explicit `null` allows exactly one null row per
    // collection, which is how a second unreceipted payment died on E11000
    // and a parent could not pay at all.
    await reconcileNullableUniqueIndexes();
    // And the indexes whose *options* carry meaning Ã¢â‚¬â€ `sparse` and the
    // `partialFilterExpression`s. Mongoose matches indexes by name and never
    // rewrites one whose options have drifted, so a live index can keep the
    // wrong spec indefinitely; the mismatch also blocks every index after it
    // from being created at all.
    await reconcileDeclaredIndexSpecs();
  })
  .catch((error) => {
    console.error('Database connection failed:', error);
    // Exit non-zero so the platform restarts or rolls the deploy back. Without
    // this the process stays up with a listening port but no database, serving
    // 5xx on every request while looking "healthy" to a load balancer.
    server.close(() => process.exit(1));
    // Do not wait on a close that cannot complete (an in-flight connection
    // would keep the process alive indefinitely).
    setTimeout(() => process.exit(1), 5000).unref();
  });
