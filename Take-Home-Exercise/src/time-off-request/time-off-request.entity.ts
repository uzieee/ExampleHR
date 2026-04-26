import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type TimeOffRequestStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled';

@Entity('time_off_requests')
export class TimeOffRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  employeeId: string;

  @Column()
  locationId: string;

  @Column({ type: 'date' })
  startDate: string;

  @Column({ type: 'date' })
  endDate: string;

  @Column('real')
  requestedDays: number;

  @Column({ type: 'varchar', length: 32, default: 'pending' })
  status: TimeOffRequestStatus;

  @Column({ type: 'varchar', length: 128, nullable: true })
  hcmTransactionId: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
