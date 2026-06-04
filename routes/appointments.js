const express = require('express');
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

    const { rows } = await pool.query(
      `INSERT INTO request_appointment
        (first_name, last_name, email, phone, service_type, appointment_date,
         start_time, end_time, session_type, client_notes, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'scheduled')
       RETURNING *`,
      [
        firstName, lastName, email, phone,
        serviceType, preferredDate, preferredTime,
        addHour(preferredTime), sessionType,
        [reasonForCounseling, additionalInfo].filter(Boolean).join(' | ') || null
      ]
    );
    const appointment = rows[0];

    await sendAppointmentEmails(appointment);

    res.json({
      success: true,
      message: 'Appointment request submitted successfully. We will contact you within 24 hours to confirm.',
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
  body('status').isIn(['scheduled', 'confirmed', 'in-progress', 'completed', 'cancelled', 'no-show'])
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
