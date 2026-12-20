import express from 'express';
import sharp from 'sharp';
import {createRateLimiter} from '../middlewares/rateLimiter.js';
import {guestReceipt, wardless} from '../services/wardless.js';

// A separate, submission-only endpoint. Guests have no profile or session.
export const guestReports = express.Router();
guestReports.post('/guest/reports',
  (req,res,next) => wardless() ? next() : res.sendStatus(404),
  createRateLimiter({windowMs: 60000, max: 5, keyPrefix: 'guest-report'}),
  express.json({limit:'7mb'}),
  async (req,res) => {
    const {idempotency_key,category_id,latitude,longitude,address_description,description,priority,image} = req.body || {};
    const text = (v,max) => typeof v === 'string' && v.trim() && v.length <= max;
    if (!text(category_id,128) || !text(address_description,500) || !text(description,2000) ||
        !Number.isFinite(latitude) || Math.abs(latitude)>90 ||
        !Number.isFinite(longitude) || Math.abs(longitude)>180 ||
        !['low','medium','high','urgent'].includes(priority) ||
        !/^[a-f0-9-]{36}$/i.test(idempotency_key) || typeof image !== 'string') {
      return res.status(400).json({message:'Check the category, photo and location.'});
    }
    let jpeg;
    try {
      const bytes = Buffer.from(image,'base64');
      if (!bytes.length || bytes.length > 5242880) throw Error();
      const input = sharp(bytes,{limitInputPixels:16000000,failOn:'warning'});
      const meta = await input.metadata();
      if (!['jpeg','webp','png'].includes(meta.format) || (meta.pages || 1) !== 1) throw Error();
      jpeg = await input.rotate().resize(960,960,{fit:'inside',withoutEnlargement:true})
        .jpeg({quality:78}).toBuffer();
      if (jpeg.length > 524288) throw Error();
    } catch {
      return res.status(400).json({message:'Choose a smaller JPEG, PNG or WebP photo.'});
    }
    const data = await guestReceipt({idempotency_key,category_id,latitude,longitude,
      address_description:address_description.trim(),description:description.trim(),
      priority,image:jpeg.toString('base64')});
    res.status(201).json({status:'success',data:{report_number:data.report_number}});
  });
