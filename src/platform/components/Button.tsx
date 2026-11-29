import type { ButtonHTMLAttributes } from 'react';
import { playSound } from '../settings/sound';
import styles from './ui.module.css';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary' | 'sun' | 'danger' | 'ghost';
  size?: 'normal' | 'large';
  block?: boolean;
}

export function Button({
  variant = 'default',
  size = 'normal',
  block = false,
  className,
  onClick,
  type = 'button',
  ...rest
}: ButtonProps) {
  const classes = [
    styles.button,
    variant !== 'default' && styles[variant],
    size === 'large' && styles.large,
    block && styles.block,
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type={type}
      className={classes}
      onClick={(event) => {
        playSound('tap');
        onClick?.(event);
      }}
      {...rest}
    />
  );
}
