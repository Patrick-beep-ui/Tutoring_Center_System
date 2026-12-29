import React, { useState, useCallback, useEffect } from 'react';
import Cropper from 'react-easy-crop';
import { Button, Dialog, DialogTitle, DialogContent, DialogActions, Slider, Typography } from '@mui/material';
import api from '../../../axiosService';
import { toast } from 'sonner';
import texts from "../../../texts/tutorProfile.json";

const Profile = ({ userId, onImageUpload }) => {
    const [imageSrc, setImageSrc] = useState(null);
    const [crop, setCrop] = useState({ x: 0, y: 0 });
    const [zoom, setZoom] = useState(1);
    const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
    const [saving, setSaving] = useState(false);
    useEffect(() => () => {
        if (imageSrc) URL.revokeObjectURL(imageSrc);
    }, [imageSrc]);


    const onCropComplete = useCallback((croppedArea, croppedAreaPixels) => {
        setCroppedAreaPixels(croppedAreaPixels);
    }, []);

    const onSelectFile = (event) => {
        if (event.target.files && event.target.files.length > 0) {
            const file = event.target.files[0];
            event.target.value = '';
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
                toast.error('Choose a JPEG, PNG or WebP file up to 5 MB.');
                return;
            }
            setCroppedAreaPixels(null);
            setImageSrc(URL.createObjectURL(file));
        }
    };

    const getCroppedImage = async () => {
        const image = await createImage(imageSrc);
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');

        // Use croppedAreaPixels to draw the cropped part
        canvas.width = 400;
        canvas.height = 400;

        ctx.drawImage(
            image,
            croppedAreaPixels.x,
            croppedAreaPixels.y,
            croppedAreaPixels.width,
            croppedAreaPixels.height,
            0,
            0,
            canvas.width,
            canvas.height
        );

        return new Promise((resolve, reject) => {
            canvas.toBlob((blob) => {
                if (blob) resolve(blob); else reject(new Error('Crop failed'));
            }, 'image/jpeg', 0.94);
        });
    };

    const createImage = (url) =>
        new Promise((resolve, reject) => {
            const image = new Image();
            image.addEventListener('load', () => resolve(image));
            image.addEventListener('error', (error) => reject(error));
            image.setAttribute('crossOrigin', 'anonymous');
            image.src = url;
        });

    const handleSave = async () => {
        if (saving || !croppedAreaPixels) return;
        setSaving(true);
        try {
            const formData = new FormData();
            formData.append('profilePic', await getCroppedImage(), 'profile.jpg');
            await api.post(`/profile-images/${userId}`, formData);
            handleCancel();
            onImageUpload();
            toast.success('Profile picture updated.');
        } catch (error) {
            toast.error(error.response?.data?.message || 'Could not save picture. Please retry.');
        } finally {
            setSaving(false);
        }
    };

    const handleCancel = () => {
        setImageSrc(null);
        setCroppedAreaPixels(null);
        setCrop({ x: 0, y: 0 });
        setZoom(1);
    };

    return (
        <>
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onSelectFile} id="image-upload" hidden />
            <Dialog
                open={Boolean(imageSrc)}
                onClose={saving ? undefined : handleCancel}
                aria-labelledby="profile-picture-title"
                maxWidth="xs"
                fullWidth
                PaperProps={{ sx: { borderRadius: 3, margin: 2, width: 'calc(100% - 32px)' } }}
            >
                <DialogTitle id="profile-picture-title" sx={{ color: '#1d2c60', fontWeight: 600 }}>
                    Edit profile picture
                </DialogTitle>
                <DialogContent>
                    <Typography variant="body2" sx={{ mb: 1.5 }}>
                        Drag the photo to center it, then adjust the zoom.
                    </Typography>
                    <div style={{
                        position: 'relative', overflow: 'hidden', background: '#161e34',
                        height: 'clamp(160px, 42dvh, 340px)', borderRadius: 10,
                    }}>
                        {imageSrc && <Cropper
                            image={imageSrc}
                            crop={crop}
                            zoom={zoom}
                            aspect={1}
                            cropShape="round"
                            showGrid={false}
                            onCropChange={setCrop}
                            onZoomChange={setZoom}
                            onCropComplete={onCropComplete}
                            onCropAreaChange={onCropComplete}
                        />}
                    </div>
                    <div style={{ display: 'flex', gap: 20, alignItems: 'center', marginTop: 16 }}>
                        <Typography variant="body2">{texts.camerasLabel.typographyLabel}</Typography>
                        <Slider
                            value={zoom}
                            min={1}
                            max={3}
                            step={0.01}
                            aria-label={texts.camerasLabel.typographyLabel}
                            disabled={saving}
                            onChange={(_, value) => setZoom(value)}
                            sx={{ color: '#1d2c60' }}
                        />
                        <Typography variant="body2" sx={{ minWidth: 42 }}>{Math.round(zoom * 100)}%</Typography>
                    </div>
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button type="button" disabled={saving} onClick={handleCancel}
                        sx={{ textTransform: 'none', color: '#1d2c60' }}>
                        {texts.camerasLabel.cancelButton}
                    </Button>
                    <Button type="button" variant="contained" disabled={saving || !croppedAreaPixels}
                        onClick={handleSave} sx={{ textTransform: 'none', backgroundColor: '#1d2c60' }}>
                        {saving ? 'Saving…' : texts.camerasLabel.saveButton}
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
};

export default Profile;
