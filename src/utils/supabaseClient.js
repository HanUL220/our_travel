import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

// Check if valid Supabase configuration is provided
export const isSupabaseConfigured = Boolean(
  supabaseUrl && 
  supabaseAnonKey && 
  !supabaseUrl.includes('your-project-id') &&
  !supabaseAnonKey.includes('your-anon-key')
);

export const supabase = isSupabaseConfigured 
  ? createClient(supabaseUrl, supabaseAnonKey) 
  : null;

/**
 * Compresses an image file in the browser using HTML5 Canvas (1080px WebP default)
 * @param {File} file 
 * @param {number} maxWidth 
 * @param {number} maxHeight 
 * @param {number} quality (0.0 to 1.0)
 * @returns {Promise<Blob>}
 */
export async function compressImage(file, maxWidth = 1080, maxHeight = 1080, quality = 0.8) {
  return new Promise((resolve, reject) => {
    // If SVG or GIF, don't compress via canvas to preserve vector/animation
    if (file.type === 'image/svg+xml' || file.type === 'image/gif') {
      resolve(file);
      return;
    }

    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // Calculate scaling
        if (width > maxWidth || height > maxHeight) {
          if (width / height > maxWidth / maxHeight) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        // Prefer WebP for maximum compression with crisp visual quality, fallback to JPEG
        canvas.toBlob(
          (webpBlob) => {
            if (webpBlob && webpBlob.type === 'image/webp') {
              resolve(webpBlob);
            } else {
              canvas.toBlob(
                (jpegBlob) => resolve(jpegBlob || file),
                'image/jpeg',
                quality
              );
            }
          },
          'image/webp',
          quality
        );
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
}

/**
 * Uploads an image to Supabase Storage Bucket ('travel-images')
 * If Supabase is not configured, automatically converts to Base64 Data URL for offline/local storage.
 * @param {File} file
 * @returns {Promise<{ url: string, isLocal: boolean, warning?: string }>}
 */
export async function uploadImage(file) {
  if (!file) throw new Error('업로드할 파일이 없습니다.');

  try {
    // 1. Client-side Image compression (1080px WebP)
    const compressedBlob = await compressImage(file);

    // 2. If Supabase is configured, upload to Supabase Storage
    if (isSupabaseConfigured && supabase) {
      const mimeType = compressedBlob.type || file.type || 'image/webp';
      let cleanExt = 'webp';
      if (mimeType === 'image/webp') cleanExt = 'webp';
      else if (mimeType === 'image/jpeg') cleanExt = 'jpg';
      else if (mimeType === 'image/png') cleanExt = 'png';
      else if (mimeType === 'image/gif') cleanExt = 'gif';
      else if (mimeType === 'image/svg+xml') cleanExt = 'svg';
      else {
        const ext = file.name.split('.').pop() || 'webp';
        cleanExt = ext.toLowerCase().replace(/[^a-z0-9]/g, '') || 'webp';
      }

      const fileName = `post_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${cleanExt}`;
      const filePath = `uploads/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('travel-images')
        .upload(filePath, compressedBlob, {
          contentType: mimeType,
          cacheControl: '31536000',
          upsert: false
        });

      if (uploadError) {
        console.error('Supabase Storage Upload Error:', uploadError);
        throw new Error(`스토리지 업로드 실패: ${uploadError.message}`);
      }

      const { data: publicUrlData } = supabase.storage
        .from('travel-images')
        .getPublicUrl(filePath);

      return {
        url: publicUrlData.publicUrl,
        isLocal: false
      };
    } else {
      // Fallback: Convert to Base64 Data URL for local use
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.readAsDataURL(compressedBlob);
        reader.onloadend = () => {
          resolve({
            url: reader.result,
            isLocal: true,
            warning: 'Supabase가 아직 연결되지 않아 로컬 브라우저에 임시 저장되었습니다.'
          });
        };
      });
    }
  } catch (error) {
    console.error('Image upload failed:', error);
    throw error;
  }
}

/**
 * Fetch all posts from Supabase DB
 */
export async function fetchPostsFromSupabase() {
  if (!isSupabaseConfigured || !supabase) return null;

  try {
    const { data, error } = await supabase
      .from('posts')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('Supabase posts fetch warning:', error.message);
      return null;
    }

    if (!data || data.length === 0) {
      return [];
    }

    // Map DB column names back to frontend object structure
    return data.map(item => ({
      id: item.id,
      title: item.title,
      location: item.location,
      tripType: item.trip_type || 'single',
      startDate: item.start_date,
      endDate: item.end_date,
      date: item.date,
      durationText: item.duration_text,
      mainImage: item.main_image,
      summary: item.summary || '',
      blocks: Array.isArray(item.blocks) ? item.blocks : (typeof item.blocks === 'string' ? JSON.parse(item.blocks) : []),
      createdAt: item.created_at
    }));
  } catch (err) {
    console.error('Failed to fetch from Supabase:', err);
    return null;
  }
}

/**
 * Upsert (Create or Update) post in Supabase and clean up removed Storage images on edit
 */
export async function savePostToSupabase(post, previousPost = null) {
  if (!isSupabaseConfigured || !supabase) return false;

  try {
    const record = {
      id: String(post.id),
      title: post.title,
      location: post.location,
      trip_type: post.tripType,
      start_date: post.startDate,
      end_date: post.endDate,
      date: post.date,
      duration_text: post.durationText || '',
      main_image: post.mainImage,
      summary: post.summary || '',
      blocks: post.blocks || [],
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase
      .from('posts')
      .upsert(record);

    if (error) {
      console.error('Supabase save post error:', error);
      throw error;
    }

    // Clean up any Storage images that were removed/replaced during editing
    if (previousPost) {
      const prevPaths = extractStoragePathsFromPost(previousPost);
      const nextPaths = new Set(extractStoragePathsFromPost(post));
      const removedPaths = prevPaths.filter(p => !nextPaths.has(p));
      if (removedPaths.length > 0) {
        const { error: storageError } = await supabase.storage
          .from('travel-images')
          .remove(removedPaths);
        if (storageError) {
          console.warn('Supabase replaced-image cleanup warning:', storageError.message);
        }
      }
    }

    return true;
  } catch (err) {
    console.error('Save post to Supabase failed:', err);
    throw err;
  }
}

/**
 * Extract Supabase Storage ('travel-images') file paths referenced in a post
 */
function extractStoragePathsFromPost(post) {
  if (!post) return [];
  const urls = [];
  if (post.mainImage) urls.push(post.mainImage);
  if (Array.isArray(post.blocks)) {
    for (const b of post.blocks) {
      if (b.type === 'image' && b.url) {
        urls.push(b.url);
      }
    }
  }

  const marker = '/storage/v1/object/public/travel-images/';
  const paths = new Set();

  for (const url of urls) {
    if (typeof url !== 'string') continue;
    const idx = url.indexOf(marker);
    if (idx !== -1) {
      const rawPath = url.slice(idx + marker.length).split('?')[0];
      if (rawPath) {
        try {
          paths.add(decodeURIComponent(rawPath));
        } catch {
          paths.add(rawPath);
        }
      }
    }
  }

  return Array.from(paths);
}

/**
 * Delete post from Supabase and clean up any uploaded images in Storage
 */
export async function deletePostFromSupabase(postId, postData = null) {
  if (!isSupabaseConfigured || !supabase) return false;

  try {
    // 1. Delete post record from DB
    const { error } = await supabase
      .from('posts')
      .delete()
      .eq('id', String(postId));

    if (error) {
      console.error('Supabase delete post error:', error);
      throw error;
    }

    // 2. Clean up associated images in Supabase Storage (best-effort)
    const storagePaths = extractStoragePathsFromPost(postData);
    if (storagePaths.length > 0) {
      const { error: storageError } = await supabase.storage
        .from('travel-images')
        .remove(storagePaths);
      if (storageError) {
        console.warn('Supabase storage cleanup warning:', storageError.message);
      }
    }

    return true;
  } catch (err) {
    console.error('Delete post from Supabase failed:', err);
    throw err;
  }
}

// ============================================================================
// Trip Planner (trip_schedules table) CRUD
// ============================================================================

/**
 * Fetch all trip schedules from Supabase DB (trip_schedules)
 */
export async function fetchSchedulesFromSupabase() {
  if (!isSupabaseConfigured || !supabase) return null;

  try {
    const { data, error } = await supabase
      .from('trip_schedules')
      .select('*')
      .order('start_date', { ascending: false });

    if (error) {
      console.warn('Supabase trip_schedules fetch warning:', error.message);
      return null;
    }

    if (!data || data.length === 0) {
      return [];
    }

    return data.map(item => ({
      id: item.id,
      location: item.location || '',
      tripType: item.trip_type || 'single',
      startDate: item.start_date || '',
      startTime: item.start_time || '',
      endDate: item.end_date || '',
      date: item.date || '',
      durationText: item.duration_text || '',
      blocks: Array.isArray(item.blocks) ? item.blocks : (typeof item.blocks === 'string' ? JSON.parse(item.blocks) : []),
      createdAt: item.created_at,
      updatedAt: item.updated_at
    }));
  } catch (err) {
    console.error('Failed to fetch trip_schedules from Supabase:', err);
    return null;
  }
}

/**
 * Upsert (Create or Update) a trip schedule in Supabase (trip_schedules)
 */
export async function saveScheduleToSupabase(schedule) {
  if (!isSupabaseConfigured || !supabase) return false;

  try {
    const record = {
      id: String(schedule.id),
      location: schedule.location,
      trip_type: schedule.tripType,
      start_date: schedule.startDate,
      start_time: schedule.startTime || '',
      end_date: schedule.endDate,
      date: schedule.date,
      duration_text: schedule.durationText || '',
      blocks: schedule.blocks || [],
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase
      .from('trip_schedules')
      .upsert(record);

    if (error) {
      console.error('Supabase save schedule error:', error);
      throw error;
    }
    return true;
  } catch (err) {
    console.error('Save schedule to Supabase failed:', err);
    throw err;
  }
}

/**
 * Delete a trip schedule from Supabase (trip_schedules)
 */
export async function deleteScheduleFromSupabase(scheduleId) {
  if (!isSupabaseConfigured || !supabase) return false;

  try {
    const { error } = await supabase
      .from('trip_schedules')
      .delete()
      .eq('id', String(scheduleId));

    if (error) {
      console.error('Supabase delete schedule error:', error);
      throw error;
    }
    return true;
  } catch (err) {
    console.error('Delete schedule from Supabase failed:', err);
    throw err;
  }
}

// ============================================================================
// D-Day Videos (dday-videos Storage bucket)
// ============================================================================

const VIDEO_EXT_RE = /\.(mp4|mov|webm|m4v|ogg)$/i;

/**
 * Fetch all video files stored in the Supabase Storage 'dday-videos' bucket
 * @returns {Promise<Array<{ id: string, name: string, url: string, downloadUrl: string, createdAt?: string }>>}
 */
export async function fetchDDayVideosFromSupabase() {
  if (!isSupabaseConfigured || !supabase) return [];

  try {
    const { data, error } = await supabase.storage
      .from('dday-videos')
      .list('', {
        limit: 50,
        sortBy: { column: 'created_at', order: 'asc' }
      });

    if (error) {
      console.warn('Supabase dday-videos list warning:', error.message);
      return [];
    }

    if (!Array.isArray(data)) return [];

    return data
      .filter((item) => {
        if (!item || !item.name || item.name.startsWith('.')) return false;
        const mime = item.metadata?.mimetype || '';
        return mime.startsWith('video/') || VIDEO_EXT_RE.test(item.name);
      })
      .map((item) => {
        const { data: pub } = supabase.storage
          .from('dday-videos')
          .getPublicUrl(item.name);
        const url = pub?.publicUrl || '';
        const separator = url.includes('?') ? '&' : '?';
        return {
          id: item.id || item.name,
          name: item.name,
          url,
          downloadUrl: url ? `${url}${separator}download=${encodeURIComponent(item.name)}` : '',
          createdAt: item.created_at || ''
        };
      })
      .filter((v) => Boolean(v.url));
  } catch (err) {
    console.error('Failed to fetch dday-videos from Supabase:', err);
    return [];
  }
}
