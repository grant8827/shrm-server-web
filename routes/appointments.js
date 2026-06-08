const express = require('express');
const crypto = require('crypto');
const { body, validationResult } = require('express-validator');
const nodemailer = require('nodemailer');
const pool = require('../db/pool');
const auth = require('../middleware/auth');
const router = express.Router();

// ── Email ─────────────────────────────────────────────────────────────────────

const createTransporter = () =>
  nodemailer.createTransport({
    host: process.env.EMAIL_HOST || 'smtp.mailgun.org',
    port: parseInt(process.env.EMAIL_PORT) || 587,
    secure: process.env.EMAIL_SECURE === 'true',
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
    tls: { rejectUnauthorized: false }
  });

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const createEmailConfirmationToken = () => {
  const token = crypto.randomBytes(32).toString('hex');
  return {
    token,
    tokenHash: hashToken(token)
  };
};

const getApiOrigin = (req) =>
  process.env.PUBLIC_API_URL ||
  process.env.API_URL ||
  `${req.protocol}://${req.get('host')}`;

const sendEmailConfirmationEmail = async (appt, confirmationUrl) => {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    console.log('⚠️ Email configuration not found for appointment email confirmation');
    return;
  }

  try {
    const transporter = createTransporter();

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: appt.email,
      subject: 'SHRM - Confirm Your Email',
      html: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
          <h2 style="color:#3c4535;border-bottom:2px solid #fac800;padding-bottom:10px;">Confirm Your Email</h2>
          <p>Dear ${appt.first_name} ${appt.last_name},</p>
          <p>Thank you for requesting an appointment with Safe Haven Restoration Ministries. Please confirm your email address so we can send your appointment request to our team.</p>
          <p style="margin:30px 0;">
            <a href="${confirmationUrl}" style="background:#3c4535;color:#ffffff;padding:14px 22px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Confirm My Email</a>
          </p>
          <p>This confirmation link will expire in 24 hours.</p>
          <p>If you did not request an appointment, you can ignore this email.</p>
          <p>Blessings,<br>The SHRM Team</p>
        </div>`
    });
    console.log('✅ Appointment email confirmation sent');
  } catch (err) {
    console.error('❌ Failed to send appointment email confirmation:', err.message);
    throw err;
  }
};

const sendAppointmentEmails = async (appt) => {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    console.log('⚠️ Email configuration not found for appointment emails');
    return;
  }
  try {
    const transporter = createTransporter();

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: appt.email,
      subject: 'SHRM - Appointment Request Received',
      html: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
          <h2 style="color:#3c4535;border-bottom:2px solid #fac800;padding-bottom:10px;">Appointment Request Received</h2>
          <p>Dear ${appt.first_name} ${appt.last_name},</p>
          <p>Thank you for scheduling with Safe Haven Restoration Ministries. We will contact you within 24 hours to confirm.</p>
          <div style="background:#f8f9fa;padding:20px;border-radius:5px;margin:20px 0;">
            <p><strong>Service:</strong> ${getServiceName(appt.service_type)}</p>
            <p><strong>Preferred Date:</strong> ${new Date(appt.appointment_date).toLocaleDateString()}</p>
            <p><strong>Preferred Time:</strong> ${appt.start_time}</p>
            <p><strong>Session Type:</strong> ${appt.session_type.replace('-', ' ')}</p>
          </div>
          <p>Blessings,<br>The SHRM Team</p>
        </div>`
    });
    console.log('✅ Client confirmation email sent');

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: process.env.ADMIN_EMAIL || process.env.EMAIL_USER || 'info@safehavenrestorationministries.com',
      subject: 'SHRM - New Appointment Request',
      html: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
          <h2 style="color:#3c4535;border-bottom:2px solid #fac800;padding-bottom:10px;">New Appointment Request</h2>
          <div style="background:#f8f9fa;padding:20px;border-radius:5px;margin:20px 0;">
            <p><strong>Name:</strong> ${appt.first_name} ${appt.last_name}</p>
            <p><strong>Email:</strong> ${appt.email}</p>
            <p><strong>Phone:</strong> ${appt.phone || 'Not provided'}</p>
            <p><strong>Service:</strong> ${getServiceName(appt.service_type)}</p>
            <p><strong>Date:</strong> ${new Date(appt.appointment_date).toLocaleDateString()}</p>
            <p><strong>Time:</strong> ${appt.start_time}</p>
            <p><strong>Session:</strong> ${appt.session_type.replace('-', ' ')}</p>
            ${appt.client_notes ? `<p><strong>Notes:</strong> ${appt.client_notes}</p>` : ''}
          </div>
          <p>Please contact the client within 24 hours.<br><strong>Appointment ID:</strong> ${appt.id}</p>
        </div>`
    });
    console.log('✅ Admin notification email sent');
  } catch (err) {
    console.error('❌ Failed to send appointment emails:', err.message);
  }
};

const getServiceName = (s) => ({
  'individual-counseling': 'Individual Counseling',
  'couples-counseling':    'Couples Counseling',
  'family-counseling':     'Family Counseling',
  'group-therapy':         'Group Therapy',
  'crisis-intervention':   'Crisis Intervention',
  'addiction-counseling':  'Addiction Counseling',
  'grief-counseling':      'Grief Counseling',
  'youth-counseling':      'Youth Counseling',
  'christian-counseling':  'Christian Counseling'
}[s] || s);

const addHour = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${String((h + 1) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

// ── Routes ────────────────────────────────────────────────────────────────────

// @route   POST /api/appointments
// @desc    Submit appointment request
// @access  Public
router.post('/', [
  body('firstName').trim().isLength({ min: 2, max: 50 }).withMessage('First name is required'),
  body('lastName').trim().isLength({ min: 2, max: 50 }).withMessage('Last name is required'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('phone').isMobilePhone().withMessage('Valid phone number is required'),
  body('serviceType').notEmpty().withMessage('Service type is required'),
  body('preferredDate').isISO8601().withMessage('Valid date is required'),
  body('preferredTime').matches(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).withMessage('Valid time is required (HH:MM)'),
  body('sessionType').isIn(['in-person', 'video-call', 'phone-call']).withMessage('Valid session type is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: 'Validation errors', errors: errors.array() });
    }

    const {
      firstName, lastName, email, phone,
      serviceType, preferredDate, preferredTime,
      sessionType, reasonForCounseling, additionalInfo
    } = req.body;

    const { token, tokenHash } = createEmailConfirmationToken();

    const { rows } = await pool.query(
      `INSERT INTO request_appointment
        (first_name, last_name, email, phone, service_type, appointment_date,
         start_time, end_time, session_type, client_notes, status,
         email_confirmation_token, email_confirmation_expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending_email_confirmation',$11,NOW() + INTERVAL '24 hours')
       RETURNING *`,
      [
        firstName, lastName, email, phone,
        serviceType, preferredDate, preferredTime,
        addHour(preferredTime), sessionType,
        [reasonForCounseling, additionalInfo].filter(Boolean).join(' | ') || null,
        tokenHash
      ]
    );
    const appointment = rows[0];

    const confirmationUrl = `${getApiOrigin(req)}/api/appointments/confirm-email/${token}`;
    await sendEmailConfirmationEmail(appointment, confirmationUrl);

    res.json({
      success: true,
      message: 'Please check your email and click the confirmation button. Your appointment request will be sent after your email is confirmed.',
      appointment
    });
  } catch (error) {
    console.error('Appointment creation error:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      hint: error.hint,
      table: error.table,
      column: error.column,
      constraint: error.constraint
    });
    res.status(500).json({ success: false, message: 'Error processing appointment request' });
  }
});

// @route   GET /api/appointments/confirm-email/:token
// @desc    Confirm appointment requester email, then notify admin and user
// @access  Public
router.get('/confirm-email/:token', async (req, res) => {
  try {
    const tokenHash = hashToken(req.params.token || '');

    const { rows } = await pool.query(
      `UPDATE request_appointment
       SET email_confirmed = TRUE,
           email_confirmed_at = NOW(),
           email_confirmation_token = NULL,
           email_confirmation_expires_at = NULL,
           status = 'scheduled',
           updated_at = NOW()
       WHERE email_confirmation_token = $1
         AND email_confirmed = FALSE
         AND email_confirmation_expires_at > NOW()
       RETURNING *`,
      [tokenHash]
    );

    if (!rows.length) {
      return res.status(400).send(`
        <div style="font-family:Arial,sans-serif;max-width:640px;margin:60px auto;padding:0 20px;color:#3c4535;">
          <h1>Email confirmation link is invalid or expired</h1>
          <p>Please submit your appointment request again if you still need to schedule an appointment.</p>
        </div>
      `);
    }

    await sendAppointmentEmails(rows[0]);

    res.send(`
      <div style="font-family:Arial,sans-serif;max-width:640px;margin:60px auto;padding:0 20px;color:#3c4535;">
        <h1>Email confirmed</h1>
        <p>Your appointment request has been sent. You will receive a confirmation email shortly.</p>
        <p>You may close this window.</p>
      </div>
    `);
  } catch (error) {
    console.error('Appointment email confirmation error:', error);
    res.status(500).send(`
      <div style="font-family:Arial,sans-serif;max-width:640px;margin:60px auto;padding:0 20px;color:#3c4535;">
        <h1>Confirmation error</h1>
        <p>Sorry, there was an error confirming your email. Please try again later.</p>
      </div>
    `);
  }
});

// @route   GET /api/appointments
// @desc    Get all appointments (admin/counselor) or filter by email query param
// @access  Private
router.get('/', auth, async (req, res) => {
  try {
    let query, params;
    if (req.user.role === 'client') {
      query = 'SELECT * FROM request_appointment WHERE email = $1 ORDER BY appointment_date, start_time';
      params = [req.user.email];
    } else {
      query = 'SELECT * FROM request_appointment ORDER BY appointment_date DESC, start_time';
      params = [];
    }
    const { rows } = await pool.query(query, params);
    res.json({ success: true, appointments: rows });
  } catch (error) {
    console.error('Get appointments error:', error);
    res.status(500).json({ success: false, message: 'Error fetching appointments' });
  }
});

// @route   GET /api/appointments/:id
// @desc    Get single appointment
// @access  Private
router.get('/:id', auth, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM request_appointment WHERE id = $1', [req.params.id]);
    const appt = rows[0];
    if (!appt) {
      return res.status(404).json({ success: false, message: 'Appointment not found' });
    }
    if (req.user.role === 'client' && appt.email !== req.user.email) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    res.json({ success: true, appointment: appt });
  } catch (error) {
    console.error('Get appointment error:', error);
    res.status(500).json({ success: false, message: 'Error fetching appointment' });
  }
});

// @route   PUT /api/appointments/:id/status
// @desc    Update appointment status
// @access  Private (counselor/admin only)
router.put('/:id/status', [auth,
  body('status').isIn(['pending_email_confirmation', 'scheduled', 'confirmed', 'in-progress', 'completed', 'cancelled', 'no-show'])
    .withMessage('Valid status is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: 'Validation errors', errors: errors.array() });
    }
    if (req.user.role === 'client') {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const { status, cancelReason } = req.body;
    const { rows } = await pool.query(
      `UPDATE request_appointment
       SET status = $1, cancel_reason = COALESCE($2, cancel_reason), updated_at = NOW()
       WHERE id = $3 RETURNING *`,
      [status, cancelReason || null, req.params.id]
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, message: 'Appointment not found' });
    }
    res.json({ success: true, message: 'Appointment status updated successfully', appointment: rows[0] });
  } catch (error) {
    console.error('Update appointment status error:', error);
    res.status(500).json({ success: false, message: 'Error updating appointment status' });
  }
});

module.exports = router;
