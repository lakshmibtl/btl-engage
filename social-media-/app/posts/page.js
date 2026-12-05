'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import useResponsive from '../../lib/useResponsive';
import { C, G, P, S } from '../../lib/theme';
import { ArrowLeft, Camera, FileText, FolderUp, Upload, Zap, Rocket, Plus, Image as ImageIcon } from 'lucide-react';
import { getApiUrl } from '../../lib/config';
import { toast } from '../../lib/toast';
import { fetchCurrentSessionUser } from '../../lib/session';

/**
 * Convert a Drupal file uri.url into a fully-qualified URL that works with the
 * php -S local server.  Paths under /system/files/ or /sites/default/files/styles/
 * must be prefixed with /index.php so the router can serve them.
 */
function resolveFileUrl(uriUrl) {
  if (!uriUrl) return null;
  if (uriUrl.startsWith('http')) return uriUrl;
  const path = (uriUrl.startsWith('/system/files/') || uriUrl.startsWith('/sites/default/files/styles/'))
    ? '/index.php' + uriUrl
    : uriUrl;
  return `${getApiUrl()}${path}`;
}

export default function PostsPage() {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newPostText, setNewPostText] = useState('');
  const [postType, setPostType] = useState('photo'); // 'photo' or 'text'
  const [imageUrl, setImageUrl] = useState('');
  const [imageUrls, setImageUrls] = useState([]);
  const [selectedFileIds, setSelectedFileIds] = useState([]);
  const [filesList, setFilesList] = useState([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [activeApiUrl, setActiveApiUrl] = useState(`${getApiUrl()}/jsonapi/post/photo`);
  const [currentUserName, setCurrentUserName] = useState('admin');

  const { isMobile } = useResponsive();

  useEffect(() => {
    fetchCurrentSessionUser()
      .then((me) => {
        if (me?.authenticated && me.name) setCurrentUserName(me.name);
      })
      .catch(() => {});
  }, []);

  const handleFileUploadToDrupal = async (event) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    setUploadingFile(true);
    setUploadStatus(`Uploading ${files.length} file(s) to Drupal...`);

    try {
      const tokenRes = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include' });
      const csrfToken = (await tokenRes.text()).trim();

      const uploaded = [];
      for (const file of files) {
        const res = await fetch(`${getApiUrl()}/jsonapi/file/file`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/octet-stream',
            'Accept': 'application/vnd.api+json',
            'Content-Disposition': `file; filename="${encodeURIComponent(file.name)}"`,
            'X-CSRF-Token': csrfToken
          },
          body: file
        });

        if (res.ok) {
          const json = await res.json();
          const createdData = json.data;
          const fileUrl = resolveFileUrl(createdData?.attributes?.uri?.url);
          if (!fileUrl || !createdData?.id) {
            toast.error(`Upload of "${file.name}" succeeded but no URL returned.`);
            continue;
          }
          setImageUrls((prev) => [...prev, fileUrl]);
          setSelectedFileIds((prev) => [...prev, createdData.id]);
          uploaded.push({
            id: createdData.id,
            filename: file.name,
            mime: file.type || 'image/png',
            size: `${(file.size / 1024).toFixed(1)} KB`,
            url: fileUrl
          });
        } else {
          const errJson = await res.json().catch(() => null);
          const detail = errJson?.errors?.[0]?.detail || `HTTP ${res.status}`;
          toast.error(`Upload failed for "${file.name}": ${detail}`);
        }
      }

      if (uploaded.length > 0) {
        setUploadStatus(`Uploaded ${uploaded.length} file(s) to Drupal.`);
        setFilesList((prev) => [...uploaded, ...prev]);
      } else {
        setUploadStatus('No files were uploaded.');
      }
    } catch (err) {
      toast.error(`Upload error: ${err.message || 'Could not reach Drupal'}`);
      setUploadStatus('Upload failed.');
    } finally {
      setUploadingFile(false);
      event.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    const url = imageUrl.trim();
    if (!url) return;
    setImageUrls((prev) => [...prev, url]);
    setImageUrl('');
  };

  const handleAddPresetImage = (url) => {
    setImageUrls((prev) => [...prev, url]);
  };

  const handleRemoveImage = (idx) => {
    setImageUrls((prev) => prev.filter((_, i) => i !== idx));
    setSelectedFileIds((prev) => prev.filter((_, i) => i !== idx));
  };

  const fetchPostsFromDrupal = useCallback(async () => {
    setLoading(true);
    let combined = [];

    // Populate the file selector list from Drupal File API
    try {
      const fileRes = await fetch(`${getApiUrl()}/jsonapi/file/file?sort=-created&page[limit]=20`, { credentials: 'include' });
      if (fileRes.ok) {
        const fileJson = await fileRes.json();
        if (fileJson.data?.length > 0) {
          const parsedFiles = fileJson.data.map((f) => ({
            id: f.id,
            filename: f.attributes?.filename || 'attached-media.png',
            mime: f.attributes?.filemime || 'image/png',
            size: f.attributes?.filesize ? `${(f.attributes.filesize / 1024).toFixed(1)} KB` : '?',
            url: resolveFileUrl(f.attributes?.uri?.url)
          })).filter((f) => f.url);
          setFilesList(parsedFiles);
        }
      }
    } catch (e) { /* file list is optional */ }

    try {
      // 1. Fetch photo posts including file entities
      const photoRes = await fetch(
        `${getApiUrl()}/jsonapi/post/photo?include=field_post_image,user_id&sort=-created&page[limit]=20`,
        { credentials: 'include' }
      );
      if (photoRes.ok) {
        const photoJson = await photoRes.json();
        const included = photoJson.included || [];

        if (photoJson.data?.length > 0) {
          const parsedPhotoPosts = photoJson.data.map((item) => {
            const imgUrls = [];
            const fileIds = [];
            const imgRel = item.relationships?.field_post_image?.data || item.relationships?.field_media_image?.data;
            const rels = Array.isArray(imgRel) ? imgRel : (imgRel ? [imgRel] : []);
            rels.forEach((rel) => {
              if (!rel?.id) return;
              const matchedInc = included.find((inc) => inc.id === rel.id);
              const url = matchedInc?.attributes?.uri?.url
                ? resolveFileUrl(matchedInc.attributes.uri.url)
                : (matchedInc?.attributes?.url || null);
              if (url) imgUrls.push(url);
              fileIds.push(rel.id);
            });

            return {
              id: item.id,
              type: 'photo',
              endpoint: '/jsonapi/post/photo',
              fileId: fileIds[0] || null,
              attributes: {
                field_post: item.attributes?.field_post || item.attributes?.body || { value: 'Shared a community photo update' },
                created: item.attributes?.created || new Date().toISOString()
              },
              images: imgUrls,
              image: imgUrls[0] || null
            };
          });
          combined.push(...parsedPhotoPosts);
        }
      }

      // 2. Fetch text posts
      const textRes = await fetch(`${getApiUrl()}/jsonapi/post/post?sort=-created&page[limit]=20`, { credentials: 'include' });
      if (textRes.ok) {
        const textJson = await textRes.json();
        if (textJson.data?.length > 0) {
          const parsedTextPosts = textJson.data.map((item) => ({
            id: item.id,
            type: 'post',
            endpoint: '/jsonapi/post/post',
            fileId: null,
            attributes: {
              field_post: item.attributes?.field_post || item.attributes?.body || { value: '' },
              created: item.attributes?.created || new Date().toISOString()
            },
            image: null
          }));
          combined.push(...parsedTextPosts);
        }
      }
    } catch (err) {
      console.error('Error fetching posts from Drupal:', err);
    }

    if (combined.length === 0) {
      setPosts(getDemoPosts());
    } else {
      combined.sort((a, b) => new Date(b.attributes.created) - new Date(a.attributes.created));
      setPosts(combined);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchPostsFromDrupal();
  }, [fetchPostsFromDrupal]);

  function getDemoPosts() {
    return [
      {
        id: 'photo-post-1',
        type: 'photo',
        endpoint: '/jsonapi/post/photo',
        attributes: {
          field_post: { value: 'Live photo post fetched via /jsonapi/post/photo endpoint!' },
          created: '2026-08-01T09:30:00Z'
        },
        image: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=1000&auto=format&fit=crop&q=80',
        author: 'Alex Rivera',
        avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80'
      },
      {
        id: 'photo-post-2',
        type: 'photo',
        endpoint: '/jsonapi/post/photo',
        attributes: {
          field_post: { value: 'Designing the new Open Social UI Design System components and responsive layout.' },
          created: '2026-08-01T08:15:00Z'
        },
        image: 'https://images.unsplash.com/photo-1507238691740-187a5b1d37b8?w=1000&auto=format&fit=crop&q=80',
        author: 'Sarah Chen',
        avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&auto=format&fit=crop&q=80'
      },
      {
        id: 'text-post-1',
        type: 'post',
        endpoint: '/jsonapi/post/post',
        attributes: {
          field_post: { value: 'Just published our new Next.js 14 frontend integration with Drupal Open Social backend!' },
          created: '2026-07-30T10:15:00Z'
        },
        image: null,
        author: 'System Admin',
        avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80'
      }
    ];
  }

  const handleCreatePost = async (e) => {
    e.preventDefault();
    if (!newPostText.trim()) return;

    const isPhoto = postType === 'photo';
    const targetEndpoint = isPhoto ? '/jsonapi/post/photo' : '/jsonapi/post/post';

    // Only use file IDs that were actually uploaded to Drupal
    const drupalFileIds = selectedFileIds.filter(Boolean);

    const payload = {
      data: {
        type: isPhoto ? 'post--photo' : 'post--post',
        attributes: {
          field_post: { value: newPostText },
          field_visibility: '1'
        }
      }
    };

    if (isPhoto && drupalFileIds.length > 0) {
      payload.data.relationships = {
        field_post_image: {
          data: drupalFileIds.map(id => ({ type: 'file--file', id }))
        }
      };
    }

    try {
      const tokenRes = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include' });
      const csrfToken = (await tokenRes.text()).trim();

      const res = await fetch(`${getApiUrl()}${targetEndpoint}`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/vnd.api+json',
          'Accept': 'application/vnd.api+json',
          'X-CSRF-Token': csrfToken
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        const detail = errJson?.errors?.[0]?.detail || `HTTP ${res.status}`;
        toast.error(`Could not create post: ${detail}`);
        return;
      }

      toast.success(isPhoto ? 'Photo post published!' : 'Text post published!');
      const authorName = currentUserName;
      recordActivityLog(
        authorName,
        isPhoto ? 'published a new photo post:' : 'published a status update:',
        newPostText.length > 30 ? newPostText.substring(0, 30) + '...' : newPostText,
        isPhoto ? 'photo' : 'edit',
        imageUrls[0] || null
      );
    } catch (err) {
      toast.error(err.message || 'Network error — could not create post');
      return;
    }

    setNewPostText('');
    setImageUrl('');
    setImageUrls([]);
    setSelectedFileIds([]);
    // Refresh feed from Drupal to show real images
    await fetchPostsFromDrupal();
  };

  async function recordActivityLog(
  user,
  action,
  target,
  icon = 'zap',
  postImage = null
) {
  try {
    const tokenRes = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include' });
    const csrfToken = (await tokenRes.text()).trim();
    let msg = `${user} ${action} "${target}"`;
    if (postImage) {
      msg += ` [img:${postImage}]`;
    }
    const response = await fetch(`${getApiUrl()}/jsonapi/activity/activity`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/vnd.api+json',
        Accept: 'application/vnd.api+json',
        'X-CSRF-Token': csrfToken
      },
      body: JSON.stringify({
        data: {
          type: 'activity--activity',
          attributes: {
            field_activity_message: msg,
            field_activity_output: msg
          }
        }
      })
    });
    if (!response.ok) {
      console.error('Activity API error:', response.status, response.statusText);
    }
  } catch (error) {
    console.error('Activity log error:', error);
  }
}

 const samplePhotoPresets = [
    { label: 'Workspace', url: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=1000&auto=format&fit=crop&q=80' },
    { label: 'Design Sprint', url: 'https://images.unsplash.com/photo-1507238691740-187a5b1d37b8?w=1000&auto=format&fit=crop&q=80' },
    { label: 'Community Summit', url: 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=1000&auto=format&fit=crop&q=80' }
  ];

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <Link href="/home" style={styles.backLink}>
              <span style={styles.iconText}>
                <ArrowLeft size={16} />
                Master Dashboard
              </span>
            </Link>
            <h1 style={styles.title}>
              <span style={styles.iconText}>
                <Camera size={24} />
                Photo Posts & Feed (/jsonapi/post/photo)
              </span>
            </h1>
            <p style={styles.subtitle}>
              Fetching & Publishing Photo Posts via Drupal JSON:API <code>/jsonapi/post/photo</code>
            </p>
          </div>
          <div style={styles.endpointBadge}>
            GET & POST Endpoint: <code>/jsonapi/post/photo</code>
          </div>
        </div>
      </header>

      <main style={styles.main}>
        {/* Create Post Form with Photo attachment option */}
        <form onSubmit={handleCreatePost} style={styles.createBox}>
          <div style={styles.typeSelectorRow}>
            <button
              type="button"
              onClick={() => setPostType('photo')}
              style={{
                ...styles.typeBtn,
                ...(postType === 'photo' ? styles.typeBtnActive : {})
              }}
            >
              <span style={styles.iconText}>
                <Camera size={14} />
                Photo Post (<code>/jsonapi/post/photo</code>)
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPostType('text')}
              style={{
                ...styles.typeBtn,
                ...(postType === 'text' ? styles.typeBtnActive : {})
              }}
            >
              <span style={styles.iconText}>
                <FileText size={14} />
                Text Post (<code>/jsonapi/post/post</code>)
              </span>
            </button>
          </div>

          <textarea
            placeholder={postType === 'photo' ? "Add a caption for your photo post..." : "Share a text status update..."}
            value={newPostText}
            onChange={(e) => setNewPostText(e.target.value)}
            style={styles.textarea}
          />

          {postType === 'photo' && (
            <div style={{ marginTop: '14px' }}>
              <label style={styles.label}>
                <span style={styles.iconText}>
                  <FolderUp size={16} />
                  Upload via <code>POST {getApiUrl()}/jsonapi/file/file</code> or select File API item:
                </span>
              </label>

              {/* Direct File Upload via POST /jsonapi/file/file */}
              <div style={{ marginBottom: '14px', padding: '14px', backgroundColor: C.primarySoft, border: `1px solid ${C.border}`, borderRadius: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <label style={{
                    ...P.btn,
                    padding: '8px 16px',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: '700',
                    cursor: 'pointer'
                  }}>
                    <span style={styles.iconText}>
                      <Upload size={16} />
                      Upload Binary Files (POST /jsonapi/file/file) — Multi-select
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleFileUploadToDrupal}
                      style={{ display: 'none' }}
                    />
                  </label>
                  <span style={{ fontSize: '12px', color: C.primary }}>
                    {uploadingFile ? 'Uploading...' : uploadStatus || 'Sends binary data with application/octet-stream to Drupal'}
                  </span>
                </div>
              </div>
              
              {/* File API list selector */}
              {filesList.length > 0 && (
                <div style={{ marginBottom: '12px', padding: '12px', backgroundColor: C.primarySoft, border: `1px solid ${C.border}`, borderRadius: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: '700', color: C.primary, display: 'block', marginBottom: '6px' }}>
                    <span style={styles.iconText}>
                      <Zap size={14} />
                      Available Files from Drupal File API (<code>/jsonapi/file/file</code>):
                    </span>
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {filesList.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          if (selectedFileIds.includes(f.id)) {
                            setSelectedFileIds((prev) => prev.filter((id) => id !== f.id));
                            setImageUrls((prev) => prev.filter((url) => url !== f.url));
                          } else {
                            setSelectedFileIds((prev) => [...prev, f.id]);
                            setImageUrls((prev) => [...prev, f.url]);
                          }
                        }}
                        style={{
                          backgroundColor: selectedFileIds.includes(f.id) ? G.brand : '#ffffff',
                          color: selectedFileIds.includes(f.id) ? '#ffffff' : C.primary,
                          border: `1px solid ${C.border}`,
                          borderRadius: '6px',
                          padding: '6px 10px',
                          fontSize: '12px',
                          fontWeight: '600',
                          cursor: 'pointer'
                        }}
                      >
                        <span style={styles.iconText}>
                          <FileText size={14} />
                          {f.filename} ({f.size})
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  placeholder="Enter image URL and click Add..."
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  style={styles.input}
                />
                <button type="button" onClick={handleAddImageUrl} style={styles.presetBtn}>
                  <span style={styles.iconText}>
                    <Plus size={14} />
                    Add
                  </span>
                </button>
              </div>

              <div style={styles.presetsRow}>
                <span style={{ fontSize: '12px', color: C.muted, fontWeight: '600' }}>Sample Photos:</span>
                {samplePhotoPresets.map((preset, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleAddPresetImage(preset.url)}
                    style={styles.presetBtn}
                  >
                    <span style={styles.iconText}>
                      <ImageIcon size={14} />
                      {preset.label}
                    </span>
                  </button>
                ))}
              </div>

              {imageUrls.length > 0 && (
                <div style={styles.previewBox}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={styles.previewLabel}>Photo Previews ({imageUrls.length}):</span>
                    {selectedFileIds.length > 0 && (
                      <span style={{ fontSize: '11px', backgroundColor: C.primarySoft, color: C.primary, padding: '2px 8px', borderRadius: '4px', fontWeight: '700' }}>
                        {selectedFileIds.length} Linked File ID(s)
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                    {imageUrls.map((url, idx) => (
                      <div key={idx} style={{ position: 'relative' }}>
                        <img src={url} alt="Preview" style={{ ...styles.previewImg, maxWidth: '150px', height: '110px', objectFit: 'cover' }} />
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(idx)}
                          style={{
                            position: 'absolute', top: '-8px', right: '-8px', width: '22px', height: '22px',
                            borderRadius: '50%', border: 'none', backgroundColor: '#ef4444', color: '#fff',
                            fontSize: '13px', fontWeight: 800, cursor: 'pointer', lineHeight: '1',
                            display: 'flex', alignItems: 'center', justifyContent: 'center'
                          }}
                          aria-label="Remove image"
                        >×</button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap', gap: '12px' }}>
            <span style={{ fontSize: '12px', color: C.muted }}>
              Submitting payload to <code>{postType === 'photo' ? '/jsonapi/post/photo' : '/jsonapi/post/post'}</code>
            </span>
            <button type="submit" style={styles.postBtn}>
              {postType === 'photo' ? (
                <span style={styles.iconText}>
                  <Rocket size={16} />
                  Post Photo (/jsonapi/post/photo)
                </span>
              ) : (
                'Publish Text Post'
              )}
            </button>
          </div>
        </form>

        {/* Feed List */}
        {loading ? (
          <div style={styles.loadingBox}>Fetching Photo Posts from /jsonapi/post/photo...</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {posts.map((post) => (
              <div key={post.id} style={styles.postCard}>
                <div style={styles.cardTopHeader}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <img
                      src={post.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80'}
                      alt="Avatar"
                      style={styles.avatarImg}
                    />
                    <div>
                      <span style={styles.authorName}>{post.author || 'Community Member'}</span>
                      <span style={styles.postDate}>
                        {new Date(post.attributes?.created).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <span
                    style={{
                      ...styles.typeTag,
                      backgroundColor: post.type === 'photo' ? C.primarySoft : '#f0ebff',
                      color: post.type === 'photo' ? C.primary : '#5b5394'
                    }}
                  >
                    <span style={styles.iconText}>
                      {post.type === 'photo' ? (
                        <>
                          <Camera size={12} />
                          Photo Post
                        </>
                      ) : (
                        <>
                          <FileText size={12} />
                          Text Post
                        </>
                      )}
                      ({post.endpoint})
                    </span>
                  </span>
                </div>

                <div style={styles.postContent}>
                  {post.attributes?.field_post?.value || post.attributes?.body?.value}
                </div>

                {post.statusNotice && (
                  <div style={{ fontSize: '12px', padding: '6px 10px', backgroundColor: '#fef3c7', color: '#92400e', borderRadius: '6px', marginBottom: '10px', fontWeight: '600' }}>
                    {post.statusNotice}
                  </div>
                )}

                {/* Render the Photos inside the Post if present or if post.type is photo */}
                {(post.images?.length ? post.images : post.image ? [post.image] : []).length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                    {(post.images?.length ? post.images : post.image ? [post.image] : []).map((img, idx) => (
                      <div key={idx} style={{ ...styles.photoContainer, flex: post.images?.length > 1 ? '1 1 45%' : '1 1 100%', minWidth: post.images?.length > 1 ? '220px' : '100%', marginBottom: 0 }}>
                        <img src={img} alt="Post Photo" style={{ ...styles.photoImage, height: post.images?.length > 1 ? '220px' : 'auto', objectFit: post.images?.length > 1 ? 'cover' : 'contain' }} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

const styles = {
  container: {
    minHeight: '100vh',
    backgroundColor: C.bg,
    color: C.heading,
    fontFamily: "var(--font-body), 'Inter', system-ui, sans-serif"
  },
  header: {
    padding: '24px 40px',
    backgroundColor: '#ffffff',
    borderBottom: `1px solid ${C.border}`
  },
  backLink: {
    color: '#4f46e5',
    textDecoration: 'none',
    fontSize: '13px',
    fontWeight: '600'
  },
  title: {
    fontSize: '26px',
    fontWeight: '800',
    margin: '6px 0 2px 0',
    color: C.heading
  },
  subtitle: {
    color: C.muted,
    fontSize: '13px',
    margin: 0
  },
  endpointBadge: {
    backgroundColor: C.primarySoft,
    border: `1px solid ${C.border}`,
    color: C.primary,
    padding: '8px 14px',
    borderRadius: '8px',
    fontSize: '13px',
    fontWeight: '600'
  },
  main: {
    maxWidth: '820px',
    margin: '0 auto',
    padding: '32px 20px'
  },
  createBox: {
    backgroundColor: '#ffffff',
    border: `1px solid ${C.border}`,
    borderRadius: '16px',
    padding: '24px',
    marginBottom: '28px',
    boxShadow: S.card
  },
  typeSelectorRow: {
    display: 'flex',
    gap: '10px',
    marginBottom: '16px',
    flexWrap: 'wrap'
  },
  typeBtn: {
    flex: 1,
    padding: '10px 14px',
    borderRadius: '8px',
    border: '1px solid #a99fd0',
    backgroundColor: '#faf8ff',
    color: '#5b5394',
    fontSize: '13px',
    fontWeight: '600',
    cursor: 'pointer'
  },
  typeBtnActive: {
    backgroundColor: G.brand,
    color: '#ffffff',
    borderColor: C.primary
  },
  textarea: {
    width: '100%',
    height: '90px',
    backgroundColor: '#ffffff',
    border: '1px solid #a99fd0',
    borderRadius: '8px',
    padding: '14px',
    color: C.heading,
    fontSize: '14px',
    outline: 'none',
    resize: 'none',
    boxSizing: 'border-box'
  },
  label: {
    display: 'block',
    fontSize: '13px',
    fontWeight: '700',
    color: '#334155',
    marginBottom: '6px'
  },
  iconText: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px'
  },
  input: {
    width: '100%',
    backgroundColor: '#ffffff',
    border: '1px solid #a99fd0',
    borderRadius: '8px',
    padding: '10px 14px',
    fontSize: '13px',
    color: C.heading,
    outline: 'none',
    boxSizing: 'border-box'
  },
  presetsRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginTop: '10px',
    flexWrap: 'wrap'
  },
  presetBtn: {
    backgroundColor: '#f0ebff',
    border: '1px solid #a99fd0',
    color: '#334155',
    borderRadius: '6px',
    padding: '4px 10px',
    fontSize: '12px',
    cursor: 'pointer'
  },
  previewBox: {
    marginTop: '12px',
    padding: '12px',
    backgroundColor: '#faf8ff',
    borderRadius: '8px',
    border: `1px solid ${C.border}`
  },
  previewLabel: {
    display: 'block',
    fontSize: '12px',
    fontWeight: '700',
    color: C.muted,
    marginBottom: '8px'
  },
  previewImg: {
    width: '100%',
    maxHeight: '220px',
    objectFit: 'cover',
    borderRadius: '6px'
  },
  postBtn: {
    ...P.btn,
    borderRadius: '8px',
    padding: '10px 22px',
    fontWeight: '700',
    fontSize: '13px',
    cursor: 'pointer'
  },
  loadingBox: {
    padding: '40px',
    textAlign: 'center',
    color: '#4f46e5',
    fontWeight: '600'
  },
  postCard: {
    backgroundColor: '#ffffff',
    border: `1px solid ${C.border}`,
    borderRadius: '16px',
    padding: '24px',
    boxShadow: S.card
  },
  cardTopHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '14px',
    flexWrap: 'wrap',
    gap: '12px'
  },
  avatarImg: {
    width: '42px',
    height: '42px',
    borderRadius: '50%',
    objectFit: 'cover'
  },
  authorName: {
    fontWeight: '700',
    fontSize: '15px',
    color: C.heading,
    display: 'block'
  },
  postDate: {
    fontSize: '12px',
    color: C.muted
  },
  typeTag: {
    fontSize: '11px',
    fontWeight: '700',
    padding: '4px 10px',
    borderRadius: '12px'
  },
  postContent: {
    fontSize: '15px',
    lineHeight: '1.6',
    color: '#2a2463',
    marginBottom: '14px'
  },
  photoContainer: {
    width: '100%',
    borderRadius: '12px',
    overflow: 'hidden',
    border: `1px solid ${C.border}`,
    marginTop: '12px'
  },
  photoImage: {
    width: '100%',
    maxHeight: '480px',
    objectFit: 'cover',
    display: 'block'
  }
};

