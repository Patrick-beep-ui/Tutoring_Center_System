import React, { useState, useCallback, useEffect, useRef  } from 'react';
import Cropper from 'react-easy-crop';
import { Button, Slider, Typography } from '@mui/material';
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
    const fileInputRef = useRef(null);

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
            croppedAreaPixels.width,
            croppedAreaPixels.height
        );

        return new Promise((resolve, reject) => {
            canvas.toBlob((blob) => {
                if (blob) resolve(blob); else reject(new Error('Crop failed'));
            }, 'image/jpeg');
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
        setCrop({ x: 0, y: 0 });
        setZoom(1);
    };

    return (
        <div>
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onSelectFile} className="photo-input" id='image-upload' ref={fileInputRef} hidden />
            {imageSrc && (
                <div className="picture-input-container">
                    <div style={{ width: '80%', height: 400 }} className="select-picture-container">
                        <Cropper
                            image={imageSrc}
                            crop={crop}
                            zoom={zoom}
                            aspect={1}
                            onCropChange={setCrop}
                            onZoomChange={setZoom}
                            onCropComplete={onCropComplete}
                        />
                    </div>
                    <div>
                        <Typography>{texts.camerasLabel.typographyLabel}</Typography>
                        <Slider
                            value={zoom}
                            min={1}
                            max={3}
                            step={0.1}
                            aria-labelledby="Zoom"
                            onChange={(e, zoom) => setZoom(zoom)}
                            sx={{
                              color: '#FFFEF6', 
                              '& .MuiSlider-thumb': {
                                  backgroundColor: '#FFFEF6', 
                              },
                              '& .MuiSlider-track': {
                                  backgroundColor: '#FFFEF6',
                              },
                              '& .MuiSlider-rail': {
                                  backgroundColor: 'grey.300', 
                              },
                          }}
                        />
                    </div>
                    <Button type="button" disabled={saving || !croppedAreaPixels} onClick={handleSave} 
                    sx={{
                      backgroundColor: 'primary.main',
                      color: 'white', 
                      '&:hover': {
                          backgroundColor: 'primary.dark', 
                      }
                  }}
                    >{texts.camerasLabel.saveButton}</Button>
                    <Button type="button" disabled={saving} onClick={handleCancel} 
                    sx={{
                      backgroundColor: 'red',
                      color: 'white', 
                      '&:hover': {
                          backgroundColor: 'darkred', 
                      },
                      marginLeft: '10px'
                  }}
                    className="cancel-picture-btn">
                        {texts.camerasLabel.cancelButton}
                    </Button>
                </div>
            )}
        </div>
    );
}

export default Profile;
